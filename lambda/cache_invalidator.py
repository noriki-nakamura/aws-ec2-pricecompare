"""CloudFront キャッシュ無効化モジュール."""

import logging
import uuid

from retry_handler import with_retry

logger = logging.getLogger(__name__)


class CacheInvalidator:
    """CloudFront のキャッシュ無効化を実行するクラス.

    CloudFront ディストリビューションに対して、料金データ用パス（/data/*）の
    キャッシュ無効化リクエストを送信します。失敗時は最大2回までリトライします。
    """

    def __init__(self, cloudfront_client):
        """CacheInvalidator を初期化する.

        Args:
            cloudfront_client: boto3 の CloudFront クライアント
        """
        self.cloudfront_client = cloudfront_client

    def invalidate_data_paths(self, distribution_id: str) -> None:
        """CloudFront の /data/* パスに対してキャッシュ無効化を実行する.

        Args:
            distribution_id: CloudFront ディストリビューション ID

        Raises:
            ClientError: 全リトライ後もキャッシュ無効化に失敗した場合
        """
        caller_reference = f"ec2-price-compare-{uuid.uuid4().hex}"
        paths = ["/data/*"]

        logger.info(
            f"Creating cache invalidation for distribution {distribution_id}, "
            f"paths: {paths}"
        )

        def _create_invalidation():
            return self.cloudfront_client.create_invalidation(
                DistributionId=distribution_id,
                InvalidationBatch={
                    "Paths": {
                        "Quantity": len(paths),
                        "Items": paths,
                    },
                    "CallerReference": caller_reference,
                },
            )

        with_retry(_create_invalidation, max_retries=2)

        logger.info(
            f"Cache invalidation created successfully for distribution "
            f"{distribution_id}"
        )
