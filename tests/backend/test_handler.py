"""Lambda ハンドラーのユニットテスト."""

from unittest.mock import MagicMock, patch

import pytest

from handler import lambda_handler, _get_region_name
from models import PriceListRef


@pytest.fixture
def env_vars(monkeypatch):
    """テスト用環境変数を設定する."""
    monkeypatch.setenv("S3_BUCKET_NAME", "test-bucket")
    monkeypatch.setenv("CLOUDFRONT_DISTRIBUTION_ID", "E1234567890")


@pytest.fixture
def mock_boto3_clients():
    """boto3 クライアントをモックする."""
    with patch("handler.boto3") as mock_boto3:
        pricing_client = MagicMock()
        s3_client = MagicMock()
        cloudfront_client = MagicMock()

        def client_factory(service, **kwargs):
            if service == "pricing":
                return pricing_client
            elif service == "s3":
                return s3_client
            elif service == "cloudfront":
                return cloudfront_client
            return MagicMock()

        mock_boto3.client.side_effect = client_factory
        yield {
            "pricing": pricing_client,
            "s3": s3_client,
            "cloudfront": cloudfront_client,
        }


@pytest.fixture
def sample_price_list_response():
    """AWS Bulk Pricing API のサンプルレスポンスを返す."""
    return {
        "products": {
            "SKU123": {
                "attributes": {
                    "servicecode": "AmazonEC2",
                    "productFamily": "Compute Instance",
                    "instanceType": "t3.micro",
                    "vcpu": "2",
                    "memory": "1 GiB",
                    "regionCode": "us-east-1",
                    "operatingSystem": "Linux",
                    "instanceFamily": "General purpose",
                    "tenancy": "Shared",
                    "capacitystatus": "Used",
                    "preInstalledSw": "NA",
                }
            }
        },
        "terms": {
            "OnDemand": {
                "SKU123": {
                    "SKU123.JRTCKXETXF": {
                        "priceDimensions": {
                            "SKU123.JRTCKXETXF.6YS6EN2CT7": {
                                "unit": "Hrs",
                                "pricePerUnit": {"USD": "0.0104"},
                            }
                        }
                    }
                }
            }
        },
    }


class TestLambdaHandler:
    """lambda_handler 関数のテスト."""

    def test_successful_pipeline(
        self, env_vars, mock_boto3_clients, sample_price_list_response
    ):
        """正常系: パイプラインが成功した場合のテスト."""
        with (
            patch("handler.PricingFetcher") as MockFetcher,
            patch("handler.S3Publisher") as MockPublisher,
            patch("handler.CacheInvalidator") as MockInvalidator,
        ):
            # PricingFetcher のセットアップ
            mock_fetcher = MockFetcher.return_value
            mock_fetcher.list_price_lists.return_value = [
                PriceListRef(
                    price_list_arn="arn:aws:pricing::123456789012:pricelist/us-east-1",
                    region_code="us-east-1",
                    currency_code="USD",
                    file_formats=["json"],
                )
            ]
            mock_fetcher.get_price_list_url.return_value = "https://example.com/price.json"
            mock_fetcher.download_price_list.return_value = (
                sample_price_list_response
            )

            # S3Publisher のセットアップ
            mock_publisher = MockPublisher.return_value

            # CacheInvalidator のセットアップ
            mock_invalidator = MockInvalidator.return_value

            result = lambda_handler({}, None)

            # 結果の検証
            assert result["successful_regions"] == 1
            assert result["failed_regions"] == 0
            assert result["total_records"] == 1

            # S3Publisher が呼ばれたことを検証
            mock_publisher.upload_region_data.assert_called_once()
            mock_publisher.upload_metadata.assert_called_once()

            # CacheInvalidator が呼ばれたことを検証
            mock_invalidator.invalidate_data_paths.assert_called_once_with(
                "E1234567890"
            )

    def test_region_failure_continues_processing(
        self, env_vars, mock_boto3_clients, sample_price_list_response
    ):
        """個別リージョンの失敗時に他のリージョンの処理を続行する."""
        with (
            patch("handler.PricingFetcher") as MockFetcher,
            patch("handler.S3Publisher") as MockPublisher,
            patch("handler.CacheInvalidator") as MockInvalidator,
        ):
            mock_fetcher = MockFetcher.return_value
            mock_fetcher.list_price_lists.return_value = [
                PriceListRef(
                    price_list_arn="arn:1",
                    region_code="us-east-1",
                    currency_code="USD",
                    file_formats=["json"],
                ),
                PriceListRef(
                    price_list_arn="arn:2",
                    region_code="us-west-2",
                    currency_code="USD",
                    file_formats=["json"],
                ),
            ]

            # us-east-1 は失敗、us-west-2 は成功
            mock_fetcher.get_price_list_url.side_effect = [
                RuntimeError("API Error"),
                "https://example.com/us-west-2.json",
            ]
            mock_fetcher.download_price_list.return_value = (
                sample_price_list_response
            )

            mock_publisher = MockPublisher.return_value
            mock_invalidator = MockInvalidator.return_value

            result = lambda_handler({}, None)

            assert result["successful_regions"] == 1
            assert result["failed_regions"] == 1

            # メタデータとキャッシュ無効化は実行される
            mock_publisher.upload_metadata.assert_called_once()
            mock_invalidator.invalidate_data_paths.assert_called_once()

    def test_cache_invalidation_failure_does_not_raise(
        self, env_vars, mock_boto3_clients, sample_price_list_response
    ):
        """キャッシュ無効化の失敗がハンドラー全体を停止させない."""
        with (
            patch("handler.PricingFetcher") as MockFetcher,
            patch("handler.S3Publisher") as MockPublisher,
            patch("handler.CacheInvalidator") as MockInvalidator,
        ):
            mock_fetcher = MockFetcher.return_value
            mock_fetcher.list_price_lists.return_value = [
                PriceListRef(
                    price_list_arn="arn:1",
                    region_code="us-east-1",
                    currency_code="USD",
                    file_formats=["json"],
                )
            ]
            mock_fetcher.get_price_list_url.return_value = "https://example.com/price.json"
            mock_fetcher.download_price_list.return_value = (
                sample_price_list_response
            )

            mock_publisher = MockPublisher.return_value
            mock_invalidator = MockInvalidator.return_value
            mock_invalidator.invalidate_data_paths.side_effect = RuntimeError(
                "CloudFront error"
            )

            # 例外が伝播しないことを検証
            result = lambda_handler({}, None)
            assert result["successful_regions"] == 1


class TestGetRegionName:
    """_get_region_name のテスト."""

    def test_known_region(self):
        """既知のリージョンに対してリージョン名を返す."""
        assert _get_region_name("us-east-1") == "US East (N. Virginia)"
        assert _get_region_name("ap-northeast-1") == "Asia Pacific (Tokyo)"

    def test_unknown_region(self):
        """未知のリージョンに対してコードをそのまま返す."""
        assert _get_region_name("unknown-region-1") == "unknown-region-1"
