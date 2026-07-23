"""AWS Pricing API からの料金データ取得モジュール."""

import logging

import requests

from models import PriceListRef
from retry_handler import with_retry

logger = logging.getLogger(__name__)


class PricingFetcher:
    """AWS Pricing API を使用して EC2 の価格リストを取得するクラス."""

    def __init__(self, pricing_client, timeout: int = 300):
        """AWS Pricing クライアントを初期化する.

        Args:
            pricing_client: boto3 の pricing クライアント
            timeout: HTTP リクエストのタイムアウト（秒）（デフォルト: 300）
        """
        self._client = pricing_client
        self._timeout = timeout

    def list_price_lists(
        self,
        service_code: str = "AmazonEC2",
        currency_code: str = "USD",
    ) -> list[PriceListRef]:
        """利用可能な価格リストのリファレンスを取得する.

        Pricing API の list_price_lists を呼び出し、指定されたサービスと
        通貨コードに一致する価格リスト ARN のリストを返します。

        Args:
            service_code: AWS サービスコード（デフォルト: "AmazonEC2"）
            currency_code: 通貨コード（デフォルト: "USD"）

        Returns:
            PriceListRef のリスト

        Raises:
            ClientError: AWS API 呼び出しが全リトライ後も失敗した場合
        """
        price_list_refs: list[PriceListRef] = []

        def _fetch_page(next_token: str | None = None) -> dict:
            params = {
                "ServiceCode": service_code,
                "CurrencyCode": currency_code,
            }
            if next_token:
                params["NextToken"] = next_token
            return with_retry(
                lambda: self._client.list_price_lists(**params)
            )

        next_token = None
        while True:
            response = _fetch_page(next_token)
            for item in response.get("PriceLists", []):
                ref = PriceListRef(
                    price_list_arn=item["PriceListArn"],
                    region_code=item.get("RegionCode", ""),
                    currency_code=item.get("CurrencyCode", currency_code),
                    file_formats=item.get("FileFormats", []),
                )
                price_list_refs.append(ref)

            next_token = response.get("NextToken")
            if not next_token:
                break

        logger.info(
            f"Retrieved {len(price_list_refs)} price list(s) "
            f"for {service_code}/{currency_code}"
        )
        return price_list_refs

    def get_price_list_url(
        self, price_list_arn: str, file_format: str = "json"
    ) -> str:
        """価格リストファイルのダウンロード URL を取得する.

        Args:
            price_list_arn: 価格リストの ARN
            file_format: ファイルフォーマット（デフォルト: "json"）

        Returns:
            ダウンロード URL 文字列

        Raises:
            ClientError: AWS API 呼び出しが全リトライ後も失敗した場合
        """
        response = with_retry(
            lambda: self._client.get_price_list_file_url(
                PriceListArn=price_list_arn,
                FileFormat=file_format,
            )
        )
        url = response["Url"]
        logger.info(f"Retrieved download URL for ARN: {price_list_arn}")
        return url

    def download_price_list(self, url: str) -> dict:
        """価格リスト JSON をダウンロードしてパースする.

        HTTP GET で指定された URL から価格リスト JSON をダウンロードし、
        辞書としてパースして返します。

        Args:
            url: ダウンロード URL

        Returns:
            パース済みの価格リスト辞書

        Raises:
            Timeout: リクエストがタイムアウトした場合（全リトライ後）
            ConnectionError: ネットワーク接続に失敗した場合（全リトライ後）
            requests.HTTPError: HTTP ステータスエラーの場合
        """
        def _download() -> requests.Response:
            resp = requests.get(url, timeout=self._timeout)
            resp.raise_for_status()
            return resp

        response = with_retry(_download)
        data = response.json()
        logger.info(f"Downloaded and parsed price list from: {url[:80]}...")
        return data
