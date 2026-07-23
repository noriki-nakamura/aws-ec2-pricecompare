"""AWS Bulk Pricing API のレスポンスを InstancePricing レコードに変換するモジュール."""

import logging

from models import InstancePricing

logger = logging.getLogger(__name__)


class DataTransformer:
    """価格リスト JSON から EC2 オンデマンド料金レコードを抽出・変換する."""

    def __init__(self) -> None:
        """DataTransformer を初期化する."""
        self._skipped_count: int = 0
        self._skipped_instance_types: list[str] = []

    @property
    def skipped_count(self) -> int:
        """スキップされたレコード数を返す."""
        return self._skipped_count

    @property
    def skipped_instance_types(self) -> list[str]:
        """スキップされたインスタンスタイプ名のリストを返す."""
        return list(self._skipped_instance_types)

    def extract_ec2_ondemand(self, raw_data: dict) -> list[InstancePricing]:
        """価格リスト JSON から EC2 オンデマンド料金レコードを抽出する.

        AWS Bulk Pricing API のレスポンスから、EC2 Compute Instance の
        オンデマンド料金レコードを抽出し、InstancePricing のリストに変換します。
        パースに失敗したレコードはスキップし、ログに記録します。

        Args:
            raw_data: AWS Bulk Pricing API から取得した価格リスト JSON

        Returns:
            InstancePricing のリスト
        """
        self._skipped_count = 0
        self._skipped_instance_types = []
        results: list[InstancePricing] = []

        products = raw_data.get("products", {})
        terms_ondemand = raw_data.get("terms", {}).get("OnDemand", {})

        for sku, product in products.items():
            attributes = product.get("attributes", {})

            # EC2 Compute Instance のみ対象
            if attributes.get("servicecode") != "AmazonEC2":
                continue
            if attributes.get("productFamily") not in (
                "Compute Instance",
                "Compute Instance (bare metal)",
            ):
                continue

            # テナンシーが Shared のもの、かつ capacitystatus が Used のもののみ対象
            if attributes.get("tenancy") not in ("Shared", "shared"):
                continue
            if attributes.get("capacitystatus") not in ("Used", "used"):
                continue

            # preInstalledSw が NA のもののみ対象（追加ソフトウェアなし）
            if attributes.get("preInstalledSw") not in ("NA", "na", ""):
                continue

            instance_type = attributes.get("instanceType", "")

            try:
                pricing_record = self._extract_pricing_for_sku(
                    sku, attributes, terms_ondemand
                )
                if pricing_record is not None:
                    results.append(pricing_record)
            except Exception as e:
                self._skipped_count += 1
                self._skipped_instance_types.append(instance_type or f"unknown-{sku}")
                logger.error(
                    f"Failed to parse record for instance type "
                    f"'{instance_type}' (SKU: {sku}): {e}"
                )

        if self._skipped_count > 0:
            logger.warning(
                f"Skipped {self._skipped_count} records: "
                f"{self._skipped_instance_types}"
            )

        logger.info(
            f"Extracted {len(results)} EC2 OnDemand pricing records, "
            f"skipped {self._skipped_count} records"
        )

        return results

    def _extract_pricing_for_sku(
        self, sku: str, attributes: dict, terms_ondemand: dict
    ) -> InstancePricing | None:
        """SKU に対応するオンデマンド料金を抽出し InstancePricing を生成する.

        Args:
            sku: 製品の SKU
            attributes: 製品属性
            terms_ondemand: OnDemand terms セクション

        Returns:
            InstancePricing レコード、または該当する料金が見つからない場合は None

        Raises:
            ValueError: パースに失敗した場合
            KeyError: 必要なフィールドが存在しない場合
        """
        # OnDemand terms からこの SKU の料金を取得
        sku_terms = terms_ondemand.get(sku)
        if not sku_terms:
            return None

        # SKU terms は offer_term_code をキーとする辞書
        price_per_hour = self._extract_hourly_price(sku_terms)
        if price_per_hour is None:
            return None

        # 属性から必須フィールドを抽出
        instance_type = attributes.get("instanceType", "")
        if not instance_type:
            raise ValueError("instanceType is empty")

        vcpu = self._parse_vcpu(attributes.get("vcpu", ""))
        memory = self._parse_memory(attributes.get("memory", ""))
        region = attributes.get("regionCode", "")
        if not region:
            raise ValueError("regionCode is empty")

        operating_system = attributes.get("operatingSystem", "")
        if not operating_system:
            raise ValueError("operatingSystem is empty")

        instance_family = attributes.get("instanceFamily", "")
        if not instance_family:
            raise ValueError("instanceFamily is empty")

        return InstancePricing(
            instance_type=instance_type,
            vcpu=vcpu,
            memory=memory,
            price_per_hour=price_per_hour,
            region=region,
            operating_system=operating_system,
            instance_family=instance_family,
        )

    def _extract_hourly_price(self, sku_terms: dict) -> float | None:
        """SKU の OnDemand terms から時間単位の USD 料金を抽出する.

        Args:
            sku_terms: SKU に対応する OnDemand terms の辞書

        Returns:
            1時間あたりの USD 料金（小数点以下6桁精度）、または見つからない場合は None
        """
        for _offer_term_code, term_data in sku_terms.items():
            price_dimensions = term_data.get("priceDimensions", {})
            for _rate_code, dimension in price_dimensions.items():
                # per-hour かつ USD の料金のみ対象
                unit = dimension.get("unit", "").lower()
                if unit != "hrs" and unit != "hr":
                    continue

                price_per_unit = dimension.get("pricePerUnit", {})
                usd_price = price_per_unit.get("USD")
                if usd_price is None:
                    continue

                # 料金文字列を float に変換（小数点以下6桁の精度を保持）
                price_value = round(float(usd_price), 6)
                return price_value

        return None

    def _parse_vcpu(self, vcpu_str: str) -> int:
        """vCPU 文字列をパースして整数に変換する.

        Args:
            vcpu_str: vCPU 値の文字列（例: "2", "4"）

        Returns:
            vCPU 数（正の整数）

        Raises:
            ValueError: パースに失敗した場合または値が不正な場合
        """
        vcpu = int(vcpu_str)
        if vcpu <= 0:
            raise ValueError(f"Invalid vcpu value: {vcpu}")
        return vcpu

    def _parse_memory(self, memory_str: str) -> float:
        """メモリ文字列をパースして数値（GiB）に変換する.

        AWS API のメモリフィールドは "4 GiB" のような形式です。

        Args:
            memory_str: メモリ値の文字列（例: "4 GiB", "0.5 GiB"）

        Returns:
            メモリサイズ（GiB 単位の正の数値）

        Raises:
            ValueError: パースに失敗した場合または値が不正な場合
        """
        # "4 GiB" -> "4"
        parts = memory_str.strip().split()
        if not parts:
            raise ValueError(f"Invalid memory value: '{memory_str}'")

        # カンマ区切りの数値に対応（例: "1,952 GiB"）
        numeric_str = parts[0].replace(",", "")
        memory = float(numeric_str)
        if memory <= 0:
            raise ValueError(f"Invalid memory value: {memory}")
        return memory

    def validate_records(self, source_count: int, result_count: int) -> bool:
        """変換元と変換後のレコード数を比較し、整合性を検証する.

        入力レコード数と、出力レコード数 + スキップ数の合計が一致するかを検証します。

        Args:
            source_count: 変換元の入力レコード数
            result_count: 変換後の出力レコード数

        Returns:
            整合性が取れている場合は True、それ以外は False
        """
        expected_total = result_count + self._skipped_count
        is_valid = source_count == expected_total

        if is_valid:
            logger.info(
                f"Record validation passed: source={source_count}, "
                f"result={result_count}, skipped={self._skipped_count}"
            )
        else:
            logger.error(
                f"Record validation failed: source={source_count}, "
                f"result={result_count}, skipped={self._skipped_count}, "
                f"expected_total={expected_total}"
            )

        return is_valid
