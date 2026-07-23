"""DataTransformer モジュールのユニットテスト."""

import logging

import pytest

from data_transformer import DataTransformer
from models import InstancePricing


def _make_product(
    sku: str = "SKU001",
    instance_type: str = "t3.micro",
    vcpu: str = "2",
    memory: str = "1 GiB",
    region_code: str = "us-east-1",
    operating_system: str = "Linux",
    instance_family: str = "General purpose",
    tenancy: str = "Shared",
    capacity_status: str = "Used",
    pre_installed_sw: str = "NA",
) -> dict:
    """テスト用のプロダクトエントリを生成する."""
    return {
        "sku": sku,
        "attributes": {
            "servicecode": "AmazonEC2",
            "productFamily": "Compute Instance",
            "instanceType": instance_type,
            "vcpu": vcpu,
            "memory": memory,
            "regionCode": region_code,
            "operatingSystem": operating_system,
            "instanceFamily": instance_family,
            "tenancy": tenancy,
            "capacitystatus": capacity_status,
            "preInstalledSw": pre_installed_sw,
        },
    }


def _make_term(sku: str = "SKU001", price_usd: str = "0.0104") -> dict:
    """テスト用の OnDemand term エントリを生成する."""
    offer_term_code = f"{sku}.JRTCKXETXF"
    rate_code = f"{offer_term_code}.6YS6EN2CT7"
    return {
        sku: {
            offer_term_code: {
                "priceDimensions": {
                    rate_code: {
                        "unit": "Hrs",
                        "pricePerUnit": {"USD": price_usd},
                    }
                }
            }
        }
    }


def _make_raw_data(products: list[dict], terms: dict) -> dict:
    """テスト用の raw_data を組み立てる."""
    products_dict = {}
    for p in products:
        products_dict[p["sku"]] = p
    return {
        "products": products_dict,
        "terms": {"OnDemand": terms},
    }


class TestExtractEc2Ondemand:
    """extract_ec2_ondemand メソッドのテスト."""

    def test_single_valid_record(self) -> None:
        """有効なレコードが1件の場合、正しい InstancePricing が返される."""
        product = _make_product()
        terms = _make_term("SKU001", "0.0104")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 1
        record = results[0]
        assert record.instance_type == "t3.micro"
        assert record.vcpu == 2
        assert record.memory == 1.0
        assert record.price_per_hour == 0.0104
        assert record.region == "us-east-1"
        assert record.operating_system == "Linux"
        assert record.instance_family == "General purpose"

    def test_multiple_valid_records(self) -> None:
        """複数の有効なレコードが正しく変換される."""
        products = [
            _make_product(sku="SKU001", instance_type="t3.micro", vcpu="2", memory="1 GiB"),
            _make_product(sku="SKU002", instance_type="m5.large", vcpu="2", memory="8 GiB"),
        ]
        terms = {
            **_make_term("SKU001", "0.0104"),
            **_make_term("SKU002", "0.096"),
        }
        raw_data = _make_raw_data(products, terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 2
        instance_types = {r.instance_type for r in results}
        assert instance_types == {"t3.micro", "m5.large"}

    def test_price_precision_6_decimals(self) -> None:
        """料金値が小数点以下6桁の精度を保持する."""
        product = _make_product()
        terms = _make_term("SKU001", "0.123456789")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 1
        assert results[0].price_per_hour == 0.123457  # round(0.123456789, 6)

    def test_memory_with_comma(self) -> None:
        """カンマ区切りのメモリ値が正しくパースされる."""
        product = _make_product(memory="1,952 GiB")
        terms = _make_term("SKU001", "0.5")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 1
        assert results[0].memory == 1952.0

    def test_skip_non_ec2_service(self) -> None:
        """AmazonEC2 以外のサービスはスキップされる."""
        product = _make_product()
        product["attributes"]["servicecode"] = "AmazonRDS"
        terms = _make_term("SKU001", "0.01")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 0

    def test_skip_non_compute_instance_family(self) -> None:
        """Compute Instance 以外の productFamily はスキップされる."""
        product = _make_product()
        product["attributes"]["productFamily"] = "Storage"
        terms = _make_term("SKU001", "0.01")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 0

    def test_skip_dedicated_tenancy(self) -> None:
        """Dedicated テナンシーはスキップされる."""
        product = _make_product(tenancy="Dedicated")
        terms = _make_term("SKU001", "0.01")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 0

    def test_skip_pre_installed_sw(self) -> None:
        """preInstalledSw が NA 以外はスキップされる."""
        product = _make_product(pre_installed_sw="SQL Server")
        terms = _make_term("SKU001", "0.01")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 0

    def test_skip_record_with_invalid_vcpu(self, caplog) -> None:
        """vCPU が不正な値の場合、レコードをスキップしログに記録する."""
        product = _make_product(vcpu="invalid")
        terms = _make_term("SKU001", "0.01")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        with caplog.at_level(logging.ERROR):
            results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 0
        assert transformer.skipped_count == 1
        assert "t3.micro" in transformer.skipped_instance_types

    def test_skip_record_with_empty_region(self, caplog) -> None:
        """regionCode が空の場合、レコードをスキップする."""
        product = _make_product(region_code="")
        terms = _make_term("SKU001", "0.01")
        raw_data = _make_raw_data([product], terms)

        transformer = DataTransformer()
        with caplog.at_level(logging.ERROR):
            results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 0
        assert transformer.skipped_count == 1

    def test_no_ondemand_terms_returns_empty(self) -> None:
        """OnDemand terms に該当 SKU がない場合、結果に含まれない."""
        product = _make_product()
        raw_data = _make_raw_data([product], {})  # 空の terms

        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand(raw_data)

        assert len(results) == 0

    def test_empty_raw_data(self) -> None:
        """空のデータの場合、空リストが返される."""
        transformer = DataTransformer()
        results = transformer.extract_ec2_ondemand({})

        assert results == []
        assert transformer.skipped_count == 0


class TestValidateRecords:
    """validate_records メソッドのテスト."""

    def test_valid_consistency(self, caplog) -> None:
        """入力数 = 出力数 + スキップ数の場合、True を返す."""
        transformer = DataTransformer()
        # skipped_count を手動セット
        transformer._skipped_count = 2

        with caplog.at_level(logging.INFO):
            result = transformer.validate_records(source_count=10, result_count=8)

        assert result is True
        assert "validation passed" in caplog.text

    def test_invalid_consistency(self, caplog) -> None:
        """入力数 != 出力数 + スキップ数の場合、False を返す."""
        transformer = DataTransformer()
        transformer._skipped_count = 1

        with caplog.at_level(logging.ERROR):
            result = transformer.validate_records(source_count=10, result_count=8)

        assert result is False
        assert "validation failed" in caplog.text

    def test_no_skipped_records(self) -> None:
        """スキップなしで全件変換成功の場合、True を返す."""
        transformer = DataTransformer()

        result = transformer.validate_records(source_count=5, result_count=5)

        assert result is True

    def test_all_skipped(self) -> None:
        """全件スキップの場合でも整合性が取れていれば True."""
        transformer = DataTransformer()
        transformer._skipped_count = 5

        result = transformer.validate_records(source_count=5, result_count=0)

        assert result is True
