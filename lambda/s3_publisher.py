"""S3 へのデータアップロードモジュール."""

import json
import logging

from models import InstancePricing, Metadata, RegionInfo
from retry_handler import with_retry

logger = logging.getLogger(__name__)


class S3Publisher:
    """リージョン別料金データとメタデータを S3 にアップロードする."""

    def __init__(self, bucket_name: str, s3_client):
        """S3Publisher を初期化する.

        Args:
            bucket_name: アップロード先の S3 バケット名
            s3_client: boto3 S3 クライアント
        """
        self.bucket_name = bucket_name
        self.s3_client = s3_client

    def upload_region_data(self, region: str, data: dict) -> None:
        """リージョン別 JSON ファイルを S3 にアップロードする.

        data は以下の構造を期待する:
        {
            "region": "us-east-1",
            "regionName": "US East (N. Virginia)",
            "lastUpdated": "2024-01-15T00:30:00Z",
            "instances": [...]
        }

        Args:
            region: リージョンコード（例: "us-east-1"）
            data: リージョン別料金データの辞書
        """
        key = f"data/{region}.json"
        body = json.dumps(data, ensure_ascii=False)

        def _upload():
            self.s3_client.put_object(
                Bucket=self.bucket_name,
                Key=key,
                Body=body,
                ContentType="application/json",
            )

        logger.info(f"Uploading region data: s3://{self.bucket_name}/{key}")
        with_retry(_upload, max_retries=3)
        logger.info(f"Successfully uploaded region data: {key}")

    def upload_metadata(self, metadata: Metadata) -> None:
        """メタデータ JSON を S3 にアップロードする.

        Metadata dataclass を camelCase JSON に変換してアップロードする。

        Args:
            metadata: Metadata dataclass のインスタンス
        """
        key = "data/metadata.json"
        metadata_dict = {
            "lastUpdated": metadata.last_updated,
            "regions": [
                {"code": r.code, "name": r.name} for r in metadata.regions
            ],
            "operatingSystems": metadata.operating_systems,
            "instanceFamilies": metadata.instance_families,
            "totalRecords": metadata.total_records,
            "source": metadata.source,
        }
        body = json.dumps(metadata_dict, ensure_ascii=False)

        def _upload():
            self.s3_client.put_object(
                Bucket=self.bucket_name,
                Key=key,
                Body=body,
                ContentType="application/json",
            )

        logger.info(f"Uploading metadata: s3://{self.bucket_name}/{key}")
        with_retry(_upload, max_retries=3)
        logger.info(f"Successfully uploaded metadata: {key}")
