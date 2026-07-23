"""指数バックオフ付きリトライハンドラーモジュール."""

import logging
import time

from botocore.exceptions import ClientError
from requests.exceptions import ConnectionError, Timeout

logger = logging.getLogger(__name__)


def with_retry(func, max_retries: int = 3, base_delay: float = 1.0):
    """指数バックオフによるリトライを行う.

    指定された関数を実行し、特定の例外が発生した場合に指数バックオフで
    リトライを行います。

    Args:
        func: 実行する関数（引数なしの callable）
        max_retries: 最大リトライ回数（デフォルト: 3）
        base_delay: 基本遅延時間（秒）（デフォルト: 1.0）

    Returns:
        func の戻り値

    Raises:
        ClientError: AWS API 呼び出しが全リトライ後も失敗した場合
        Timeout: HTTP リクエストが全リトライ後もタイムアウトした場合
        ConnectionError: ネットワーク接続が全リトライ後も失敗した場合
    """
    for attempt in range(max_retries + 1):
        try:
            return func()
        except (ClientError, Timeout, ConnectionError) as e:
            if attempt == max_retries:
                logger.error(f"All {max_retries} retries failed: {e}")
                raise
            delay = base_delay * (2 ** attempt)
            logger.warning(
                f"Attempt {attempt + 1} failed, retrying in {delay}s: {e}"
            )
            time.sleep(delay)
