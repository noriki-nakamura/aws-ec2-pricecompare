"""EC2 Price Compare Lambda ハンドラー.

PricingFetcher → DataTransformer → S3Publisher → CacheInvalidator の順で
パイプラインを実行し、リージョン別の EC2 オンデマンド料金データを S3 に出力する。
"""

import logging
import os
from datetime import datetime, timezone

import boto3

from cache_invalidator import CacheInvalidator
from data_transformer import DataTransformer
from models import Metadata, RegionInfo
from pricing_fetcher import PricingFetcher
from s3_publisher import S3Publisher

logger = logging.getLogger()
logger.setLevel(logging.INFO)


def lambda_handler(event, context):
    """Lambda エントリーポイント.

    AWS Bulk Pricing API から EC2 オンデマンド料金データを取得し、
    リージョン別 JSON として S3 に出力し、CloudFront のキャッシュを無効化する。

    Args:
        event: Lambda イベント（EventBridge スケジュールから起動）
        context: Lambda コンテキスト

    Returns:
        処理結果のサマリー辞書
    """
    # 環境変数の取得
    s3_bucket_name = os.environ["S3_BUCKET_NAME"]
    cloudfront_distribution_id = os.environ["CLOUDFRONT_DISTRIBUTION_ID"]

    # boto3 クライアントの作成
    pricing_client = boto3.client("pricing", region_name="us-east-1")
    s3_client = boto3.client("s3")
    cloudfront_client = boto3.client("cloudfront")

    # パイプラインコンポーネントの初期化
    fetcher = PricingFetcher(pricing_client)
    transformer = DataTransformer()
    publisher = S3Publisher(s3_bucket_name, s3_client)
    invalidator = CacheInvalidator(cloudfront_client)

    # タイムスタンプ
    last_updated = datetime.now(timezone.utc).isoformat()

    # 価格リスト一覧を取得
    logger.info("Fetching price list references from AWS Bulk Pricing API")
    price_list_refs = fetcher.list_price_lists()

    # 処理結果カウンター
    successful_regions = 0
    failed_regions = 0
    total_skipped_records = 0
    total_records = 0
    region_infos: list[RegionInfo] = []
    all_operating_systems: set[str] = set()
    all_instance_families: set[str] = set()

    # リージョン別に処理
    for ref in price_list_refs:
        region_code = ref.region_code
        try:
            logger.info(f"Processing region: {region_code}")

            # ダウンロード URL を取得
            url = fetcher.get_price_list_url(ref.price_list_arn)

            # 価格リスト JSON をダウンロード
            raw_data = fetcher.download_price_list(url)

            # EC2 オンデマンド料金を抽出
            records = transformer.extract_ec2_ondemand(raw_data)

            # レコード数の整合性を検証
            products = raw_data.get("products", {})
            source_count = len(records) + transformer.skipped_count
            transformer.validate_records(source_count, len(records))

            # スキップ数を集計
            total_skipped_records += transformer.skipped_count

            if not records:
                logger.warning(
                    f"No records extracted for region {region_code}, skipping"
                )
                failed_regions += 1
                continue

            # リージョン別データを構築
            region_data = {
                "region": region_code,
                "regionName": _get_region_name(region_code),
                "lastUpdated": last_updated,
                "instances": [
                    {
                        "instanceType": r.instance_type,
                        "vcpu": r.vcpu,
                        "memory": r.memory,
                        "pricePerHour": r.price_per_hour,
                        "operatingSystem": r.operating_system,
                        "instanceFamily": r.instance_family,
                    }
                    for r in records
                ],
            }

            # S3 にアップロード
            publisher.upload_region_data(region_code, region_data)

            # メタデータ集計
            successful_regions += 1
            total_records += len(records)
            region_infos.append(
                RegionInfo(
                    code=region_code,
                    name=_get_region_name(region_code),
                )
            )
            for r in records:
                all_operating_systems.add(r.operating_system)
                all_instance_families.add(r.instance_family)

            logger.info(
                f"Region {region_code}: {len(records)} records uploaded, "
                f"{transformer.skipped_count} skipped"
            )

        except Exception as e:
            failed_regions += 1
            logger.error(
                f"Failed to process region {region_code}: {e}",
                exc_info=True,
            )
            continue

    # メタデータを S3 にアップロード
    metadata = Metadata(
        last_updated=last_updated,
        regions=sorted(region_infos, key=lambda r: r.code),
        operating_systems=sorted(all_operating_systems),
        instance_families=sorted(all_instance_families),
        total_records=total_records,
        source="AWS Bulk Pricing API",
    )
    publisher.upload_metadata(metadata)

    # CloudFront キャッシュ無効化
    try:
        invalidator.invalidate_data_paths(cloudfront_distribution_id)
    except Exception as e:
        logger.error(f"Cache invalidation failed: {e}", exc_info=True)

    # サマリーログ出力
    summary = {
        "successful_regions": successful_regions,
        "failed_regions": failed_regions,
        "skipped_records": total_skipped_records,
        "total_records": total_records,
    }
    logger.info(f"Pipeline completed: {summary}")

    return summary


# リージョンコードからリージョン名へのマッピング
_REGION_NAMES = {
    "us-east-1": "US East (N. Virginia)",
    "us-east-2": "US East (Ohio)",
    "us-west-1": "US West (N. California)",
    "us-west-2": "US West (Oregon)",
    "af-south-1": "Africa (Cape Town)",
    "ap-east-1": "Asia Pacific (Hong Kong)",
    "ap-south-1": "Asia Pacific (Mumbai)",
    "ap-south-2": "Asia Pacific (Hyderabad)",
    "ap-southeast-1": "Asia Pacific (Singapore)",
    "ap-southeast-2": "Asia Pacific (Sydney)",
    "ap-southeast-3": "Asia Pacific (Jakarta)",
    "ap-southeast-4": "Asia Pacific (Melbourne)",
    "ap-northeast-1": "Asia Pacific (Tokyo)",
    "ap-northeast-2": "Asia Pacific (Seoul)",
    "ap-northeast-3": "Asia Pacific (Osaka)",
    "ca-central-1": "Canada (Central)",
    "ca-west-1": "Canada West (Calgary)",
    "eu-central-1": "Europe (Frankfurt)",
    "eu-central-2": "Europe (Zurich)",
    "eu-west-1": "Europe (Ireland)",
    "eu-west-2": "Europe (London)",
    "eu-west-3": "Europe (Paris)",
    "eu-south-1": "Europe (Milan)",
    "eu-south-2": "Europe (Spain)",
    "eu-north-1": "Europe (Stockholm)",
    "il-central-1": "Israel (Tel Aviv)",
    "me-south-1": "Middle East (Bahrain)",
    "me-central-1": "Middle East (UAE)",
    "sa-east-1": "South America (São Paulo)",
}


def _get_region_name(region_code: str) -> str:
    """リージョンコードからリージョン名を取得する.

    マッピングに存在しない場合はリージョンコードをそのまま返す。

    Args:
        region_code: AWS リージョンコード

    Returns:
        リージョン名の文字列
    """
    return _REGION_NAMES.get(region_code, region_code)
