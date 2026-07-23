"""EC2 Price Compare のデータモデル定義."""

from dataclasses import dataclass


@dataclass
class PriceListRef:
    """Pricing API の価格リスト参照情報."""

    price_list_arn: str  # 価格リストの ARN
    region_code: str  # e.g., "us-east-1"
    currency_code: str  # e.g., "USD"
    file_formats: list[str]  # e.g., ["json", "csv"]


@dataclass
class RegionInfo:
    """リージョン情報."""

    code: str  # e.g., "us-east-1"
    name: str  # e.g., "US East (N. Virginia)"


@dataclass
class InstancePricing:
    """EC2 インスタンスの料金レコード."""

    instance_type: str  # e.g., "t3.micro"
    vcpu: int  # vCPU 数
    memory: float  # メモリサイズ（GiB）
    price_per_hour: float  # 1時間あたりの料金（USD、小数点以下6桁保持）
    region: str  # e.g., "us-east-1"
    operating_system: str  # e.g., "Linux", "Windows"
    instance_family: str  # e.g., "General purpose"


@dataclass
class Metadata:
    """料金データのメタデータ."""

    last_updated: str  # ISO 8601 形式の最終更新日時
    regions: list[RegionInfo]  # 利用可能なリージョン一覧
    operating_systems: list[str]  # 利用可能な OS 一覧
    instance_families: list[str]  # 利用可能なインスタンスファミリー一覧
    total_records: int  # 総レコード数
    source: str  # データソース名（"AWS Bulk Pricing API"）
