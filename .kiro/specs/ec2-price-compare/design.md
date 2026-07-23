# Design Document: EC2 Price Compare

## Overview

EC2 インスタンスタイプの料金比較 Web サイトを、AWS サーバーレス構成で構築します。バックエンドの Data Pipeline（Lambda + EventBridge）が AWS Bulk Pricing API から料金データを取得・加工し、JSON 形式の静的ファイルとして S3 に出力します。フロントエンドは S3 + CloudFront でホスティングされる静的サイト（SPA）として、ユーザーにインタラクティブな料金比較機能を提供します。

### 設計の主要な判断事項

| 判断項目 | 選択 | 理由 |
|---------|------|------|
| データ取得方式 | Bulk Pricing API（リージョン別 JSON ファイル） | Query API より高スループットで EC2 の全インスタンス料金を一括取得可能 |
| フロントエンド技術 | Vanilla JavaScript（バンドラなし） | 静的サイトとして S3 から配信。ビルドプロセスを最小化し運用コスト削減 |
| データ形式 | リージョン別 JSON ファイル | クライアント側でのフィルタリング・ソートを効率化 |
| Lambda ランタイム | Python 3.12 | boto3 標準搭載、JSON パース処理に最適 |
| スケジューリング | EventBridge Scheduler | cron 式による定期実行。Lambda との統合が容易 |
| IaC ツール | Terraform | 宣言的なリソース管理、状態管理、プラン/適用の2段階デプロイ |

## Architecture

### システム構成図

```mermaid
graph TB
    subgraph "ユーザー"
        Browser[ブラウザ]
    end

    subgraph "AWS - コンテンツ配信"
        CF[CloudFront Distribution]
        S3_Web[S3 Bucket<br/>静的サイト]
    end

    subgraph "AWS - データパイプライン"
        EB[EventBridge Scheduler<br/>UTC 0:00 日次実行]
        Lambda[Lambda Function<br/>Python 3.12]
        S3_Data[S3 Bucket<br/>料金データ JSON]
    end

    subgraph "AWS - 外部"
        PricingAPI[AWS Bulk Pricing API]
    end

    Browser -->|HTTPS| CF
    CF -->|OAC| S3_Web
    CF -->|OAC| S3_Data
    EB -->|スケジュール起動| Lambda
    Lambda -->|ListPriceLists<br/>GetPriceListFileUrl<br/>Download| PricingAPI
    Lambda -->|PutObject| S3_Data
    Lambda -->|CreateInvalidation| CF
```

### データフロー

```mermaid
sequenceDiagram
    participant EB as EventBridge
    participant L as Lambda
    participant API as Bulk Pricing API
    participant S3 as S3
    participant CF as CloudFront

    EB->>L: スケジュール起動（UTC 0:00）
    L->>API: ListPriceLists(AmazonEC2, USD)
    API-->>L: PriceListArn リスト
    loop 各リージョン
        L->>API: GetPriceListFileUrl(PriceListArn)
        API-->>L: ダウンロード URL
        L->>API: HTTP GET（価格リスト JSON）
        API-->>L: 価格リスト JSON
        L->>L: EC2 オンデマンド料金を抽出・変換
        L->>S3: PutObject（リージョン別 JSON）
    end
    L->>S3: PutObject（メタデータ JSON）
    L->>CF: CreateInvalidation（/data/*）
```

### S3 バケット構成

```
s3://ec2-price-compare-site/
├── index.html
├── css/
│   └── style.css
├── js/
│   └── app.js
└── data/
    ├── metadata.json          # メタデータ（更新日時、リージョン一覧等）
    ├── us-east-1.json         # リージョン別料金データ
    ├── us-west-2.json
    ├── ap-northeast-1.json
    └── ...
```

## Components and Interfaces

### 1. Data Pipeline（Lambda Function）

Lambda 関数は以下のモジュールで構成されます。

```mermaid
classDiagram
    class Handler {
        +lambda_handler(event, context)
    }
    class PricingFetcher {
        +list_price_lists(service_code, currency_code) List~PriceListRef~
        +get_price_list_url(price_list_arn, file_format) str
        +download_price_list(url) dict
    }
    class DataTransformer {
        +extract_ec2_ondemand(raw_data) List~InstancePricing~
        +validate_records(source_count, result_count) bool
    }
    class S3Publisher {
        +upload_region_data(region, data) None
        +upload_metadata(metadata) None
    }
    class CacheInvalidator {
        +invalidate_data_paths(distribution_id) None
    }
    class RetryHandler {
        +with_retry(func, max_retries, backoff) T
    }

    Handler --> PricingFetcher
    Handler --> DataTransformer
    Handler --> S3Publisher
    Handler --> CacheInvalidator
    PricingFetcher --> RetryHandler
    CacheInvalidator --> RetryHandler
```

#### PricingFetcher インターフェース

```python
class PricingFetcher:
    def __init__(self, pricing_client, timeout: int = 300):
        """AWS Pricing クライアントを初期化する"""

    def list_price_lists(self, service_code: str = "AmazonEC2", currency_code: str = "USD") -> list[PriceListRef]:
        """利用可能な価格リストのリファレンスを取得する"""

    def get_price_list_url(self, price_list_arn: str, file_format: str = "json") -> str:
        """価格リストファイルのダウンロード URL を取得する"""

    def download_price_list(self, url: str) -> dict:
        """価格リスト JSON をダウンロードしてパースする"""
```

#### DataTransformer インターフェース

```python
class DataTransformer:
    def extract_ec2_ondemand(self, raw_data: dict) -> list[InstancePricing]:
        """価格リスト JSON から EC2 オンデマンド料金レコードを抽出する"""

    def validate_records(self, source_count: int, result_count: int) -> bool:
        """変換元と変換後のレコード数を比較し、整合性を検証する"""
```

### 2. Static Site（フロントエンド）

フロントエンドはビルドプロセスなしの Vanilla JavaScript で構築します。

#### モジュール構成

| ファイル | 責務 |
|---------|------|
| `index.html` | ページ構造、テーブル、フィルタ UI |
| `css/style.css` | レスポンシブスタイル（3 段階ブレークポイント） |
| `js/app.js` | データ取得、フィルタリング、ソート、レンダリング |

#### app.js の主要関数

```javascript
// データ取得
async function fetchPricingData(region) -> InstancePricing[]
async function fetchMetadata() -> Metadata

// フィルタリング
function filterInstances(instances, filters) -> InstancePricing[]

// ソート
function sortInstances(instances, column, direction) -> InstancePricing[]

// レンダリング
function renderTable(instances) -> void
function renderFilters(metadata) -> void
function renderError(message) -> void
```

### 3. Infrastructure Components

| コンポーネント | AWS サービス | 設定 |
|--------------|-------------|------|
| コンテンツ配信 | CloudFront | OAC によるオリジンアクセス、HTTPS 強制 |
| 静的ファイルホスティング | S3 | パブリックアクセスブロック有効 |
| データ処理 | Lambda | Python 3.12、メモリ 512MB、タイムアウト 900s |
| スケジューリング | EventBridge Scheduler | rate(1 day)、UTC 0:00 |
| ログ | CloudWatch Logs | Lambda 実行ログ |

## Deployment（Terraform IaC）

### Terraform モジュール構成

インフラストラクチャのデプロイは Terraform で管理します。以下のモジュール構成でリソースを管理します。

```
terraform/
├── main.tf              # プロバイダー設定、モジュール呼び出し
├── variables.tf         # 入力変数定義
├── outputs.tf           # 出力値定義
├── terraform.tfvars     # 環境固有の変数値
├── backend.tf           # State 管理（S3 + DynamoDB）
└── modules/
    ├── s3/              # S3 バケット（サイト + データ）
    │   ├── main.tf
    │   ├── variables.tf
    │   └── outputs.tf
    ├── cloudfront/       # CloudFront ディストリビューション + OAC
    │   ├── main.tf
    │   ├── variables.tf
    │   └── outputs.tf
    ├── lambda/           # Lambda 関数 + IAM ロール
    │   ├── main.tf
    │   ├── variables.tf
    │   └── outputs.tf
    └── scheduler/        # EventBridge Scheduler
        ├── main.tf
        ├── variables.tf
        └── outputs.tf
```

### 管理対象リソース

| モジュール | リソース | 説明 |
|-----------|---------|------|
| s3 | `aws_s3_bucket` | 静的サイト + 料金データ用バケット |
| s3 | `aws_s3_bucket_policy` | CloudFront OAC からのアクセス許可 |
| s3 | `aws_s3_bucket_public_access_block` | パブリックアクセスブロック |
| cloudfront | `aws_cloudfront_distribution` | CDN ディストリビューション |
| cloudfront | `aws_cloudfront_origin_access_control` | S3 オリジンアクセス制御 |
| lambda | `aws_lambda_function` | データパイプライン Lambda |
| lambda | `aws_iam_role` | Lambda 実行ロール |
| lambda | `aws_iam_role_policy` | S3/CloudFront/Pricing API 操作権限 |
| lambda | `aws_cloudwatch_log_group` | Lambda ログ保持（14日） |
| scheduler | `aws_scheduler_schedule` | 日次スケジュール（UTC 0:00） |
| scheduler | `aws_iam_role` | Scheduler が Lambda を起動する権限 |

### デプロイフロー

```mermaid
graph LR
    Dev[開発者] -->|terraform plan| Plan[変更プラン確認]
    Plan -->|terraform apply| Apply[リソース作成/更新]
    Apply --> S3Upload[静的ファイル<br/>S3 アップロード]
    S3Upload --> CF[CloudFront<br/>キャッシュ無効化]
```

### State 管理

- **Backend**: S3 バケット + DynamoDB テーブルによるリモート State 管理
- **State Lock**: DynamoDB による排他制御で並行デプロイを防止

### Lambda デプロイ方式

Lambda 関数のコードは Terraform の `archive_file` データソースで ZIP 化し、`aws_lambda_function` リソースの `filename` に指定します。コード変更時は `source_code_hash` の変化により自動的に更新されます。

### 静的サイトのデプロイ

静的サイトファイル（HTML/CSS/JS）は `aws_s3_object` リソースまたは Terraform 外の CLI スクリプト（`aws s3 sync`）でアップロードします。Terraform の `null_resource` + `local-exec` プロビジョナーで一貫したデプロイパイプラインを構成することも可能です。

## Data Models

### InstancePricing（料金レコード）

```typescript
interface InstancePricing {
  instanceType: string;      // e.g., "t3.micro"
  vcpu: number;              // vCPU 数
  memory: number;            // メモリサイズ（GiB）
  pricePerHour: number;      // 1時間あたりの料金（USD、小数点以下6桁保持）
  region: string;            // e.g., "us-east-1"
  operatingSystem: string;   // e.g., "Linux", "Windows"
  instanceFamily: string;    // e.g., "General purpose"
}
```

### Metadata（メタデータ）

```typescript
interface Metadata {
  lastUpdated: string;        // ISO 8601 形式の最終更新日時
  regions: RegionInfo[];      // 利用可能なリージョン一覧
  operatingSystems: string[]; // 利用可能な OS 一覧
  instanceFamilies: string[]; // 利用可能なインスタンスファミリー一覧
  totalRecords: number;       // 総レコード数
  source: string;             // データソース名（"AWS Bulk Pricing API"）
}

interface RegionInfo {
  code: string;               // e.g., "us-east-1"
  name: string;               // e.g., "US East (N. Virginia)"
}
```

### FilterState（フィルタ状態）

```typescript
interface FilterState {
  region: string | null;          // 選択中のリージョン
  operatingSystem: string | null; // 選択中の OS
  instanceFamily: string | null;  // 選択中のインスタンスファミリー
  searchText: string;             // テキスト検索文字列
}
```

### SortState（ソート状態）

```typescript
interface SortState {
  column: "instanceType" | "vcpu" | "memory" | "pricePerHour";
  direction: "asc" | "desc";
}
```

### リージョン別 JSON ファイル構造

```json
{
  "region": "us-east-1",
  "regionName": "US East (N. Virginia)",
  "lastUpdated": "2024-01-15T00:30:00Z",
  "instances": [
    {
      "instanceType": "t3.micro",
      "vcpu": 2,
      "memory": 1.0,
      "pricePerHour": 0.010400,
      "operatingSystem": "Linux",
      "instanceFamily": "General purpose"
    }
  ]
}
```


## Correctness Properties

*プロパティとは、システムのすべての有効な実行において真であるべき特性や振る舞いのことです。人間が読める仕様と、機械で検証可能な正しさの保証との橋渡しとなる形式的な記述です。*

### Property 1: 構造化データの必須フィールド保持

*任意の* 有効な AWS Bulk Pricing API の価格リスト JSON に対して、DataTransformer による変換後の各 InstancePricing レコードは、instanceType（空でない文字列）、vcpu（正の整数）、memory（正の数値）、pricePerHour（0以上の数値）、region（空でない文字列）、operatingSystem（空でない文字列）を全て含むこと。

**Validates: Requirements 1.2**

### Property 2: JSON シリアライゼーションのラウンドトリップ

*任意の* 有効な InstancePricing レコードの配列に対して、JSON シリアライズしてからデシリアライズした結果は、元のデータと等価であること。

**Validates: Requirements 1.4**

### Property 3: 部分失敗時の成功データ保持

*任意の* リージョンの成功/失敗パターンに対して、Data Pipeline の出力には成功したリージョンの料金データのみが含まれ、失敗したリージョンのデータは含まれないこと。

**Validates: Requirements 1.5**

### Property 4: ソートの正確性

*任意の* インスタンスリストとソートカラム（instanceType, vcpu, memory, pricePerHour）に対して、sortInstances 関数の結果は指定カラムの値が昇順（または降順）に並んでいること。

**Validates: Requirements 3.3**

### Property 5: テーブルレンダリングの必須情報包含

*任意の* InstancePricing レコードに対して、テーブル行のレンダリング結果にはインスタンスタイプ名、vCPU 数、メモリサイズ（GiB 単位）、1時間あたりの料金（USD、小数点以下4桁）が全て含まれること。

**Validates: Requirements 3.2**

### Property 6: 複合フィルタの AND 条件適用

*任意の* インスタンスリストとフィルタ条件の組み合わせ（リージョン、OS、インスタンスファミリー）に対して、filterInstances 関数の結果に含まれるすべてのレコードは、設定された全フィルタ条件を満たし、かつ全条件を満たすレコードが漏れなく含まれること。

**Validates: Requirements 4.1, 4.2, 4.3, 4.5**

### Property 7: テキスト検索の大文字小文字無視部分一致

*任意の* インスタンスリストと検索文字列（1文字以上）に対して、テキスト検索フィルタの結果に含まれるすべてのレコードは、インスタンスタイプ名に検索文字列が大文字小文字を無視して部分一致し、かつ部分一致するすべてのレコードが結果に含まれること。

**Validates: Requirements 4.4**

### Property 8: フィルタリセットの全データ復元

*任意の* フィルタ状態（リージョン、OS、ファミリー、テキスト検索が設定された状態）に対して、リセット操作後のフィルタ結果は元の全インスタンスリストと等しいこと。

**Validates: Requirements 4.7**

### Property 9: 料金精度の保持

*任意の* 有効な料金文字列（例: "0.0104", "1.234567"）に対して、DataTransformer による数値変換後の値は小数点以下6桁の精度を保持し、通貨単位が USD であること。

**Validates: Requirements 7.2**

### Property 10: 変換整合性とスキップレコードの正確性

*任意の* 有効なレコードと不正なレコードが混在する入力データに対して、変換後の出力レコード数とスキップレコード数の合計は入力レコード数と等しく、出力には不正レコードが含まれないこと。

**Validates: Requirements 7.3, 7.4**

## Error Handling

### Data Pipeline のエラーハンドリング

| エラーケース | 処理 | リトライ | フォールバック |
|-------------|------|---------|-------------|
| Pricing API HTTP 4xx/5xx | ログ記録 + リトライ | 最大3回（指数バックオフ） | 前回取得データ保持 |
| Pricing API タイムアウト | ログ記録 + リトライ | 最大3回 | 前回取得データ保持 |
| 個別リージョンの取得失敗 | 該当リージョンをスキップ | 3回 | 成功分のみ出力 |
| レコードのパース失敗 | 該当レコードをスキップ | なし | スキップ数をログ記録 |
| S3 PutObject 失敗 | ログ記録 + リトライ | 最大3回 | 前回ファイル保持 |
| CloudFront InvalidateCache 失敗 | ログ記録 + リトライ | 最大2回 | エラーログのみ |

### リトライ戦略

```python
def with_retry(func, max_retries: int = 3, base_delay: float = 1.0):
    """指数バックオフによるリトライ"""
    for attempt in range(max_retries + 1):
        try:
            return func()
        except (ClientError, Timeout, ConnectionError) as e:
            if attempt == max_retries:
                logger.error(f"All {max_retries} retries failed: {e}")
                raise
            delay = base_delay * (2 ** attempt)
            logger.warning(f"Attempt {attempt + 1} failed, retrying in {delay}s: {e}")
            time.sleep(delay)
```

### フロントエンドのエラーハンドリング

| エラーケース | 処理 | UI 表示 |
|-------------|------|---------|
| データ JSON の fetch 失敗 | コンソールエラー | 「データを取得できませんでした」メッセージ |
| JSON パースエラー | コンソールエラー | 「データを取得できませんでした」メッセージ |
| フィルタ結果が0件 | 正常動作 | 「該当する結果がありません」メッセージ |
| metadata.json の取得失敗 | コンソール警告 | フィルタ UI をデフォルト値で表示 |

## Testing Strategy

### テストアプローチ

本プロジェクトでは、以下の2つのアプローチを併用してテストを行います。

1. **プロパティベーステスト（PBT）**: 上記 Correctness Properties で定義した普遍的な性質を、ランダムに生成した多数の入力で検証します
2. **ユニットテスト**: 具体的なシナリオ、エッジケース、エラー条件を確認します

### プロパティベーステスト

- **バックエンド（Python）**: [Hypothesis](https://hypothesis.readthedocs.io/) を使用
- **フロントエンド（JavaScript）**: [fast-check](https://fast-check.dev/) を使用
- 各プロパティテストは最低 **100 回** のイテレーションを実行します
- 各テストは設計ドキュメントのプロパティを参照するタグを含めます
  - タグ形式: `Feature: ec2-price-compare, Property {番号}: {プロパティテキスト}`

### ユニットテスト

- **バックエンド（Python）**: pytest
- **フロントエンド（JavaScript）**: Vitest

#### バックエンドユニットテスト

- API レスポンスのモックを使ったリトライロジックのテスト（Req 1.3）
- CloudFront キャッシュ無効化のリトライテスト（Req 2.5）
- スケジュール実行失敗時のフォールバックテスト（Req 2.4）

#### フロントエンドユニットテスト

- 初期表示時のデフォルトソート確認（Req 3.1）
- 最終更新日時の表示確認（Req 3.4）
- データ取得失敗時のエラーメッセージ確認（Req 3.5）
- フィルタ結果0件時のメッセージ確認（Req 4.6）
- フッターのデータソース情報表示確認（Req 7.5）

### 統合テスト

- Lambda 関数の E2E 実行テスト（モック S3/CloudFront）
- S3 への実ファイル出力テスト（localstack 等の利用）

### 手動テスト

- レスポンシブデザインの確認（Req 6.1, 6.2, 6.3）
- 各ブレークポイントでのレイアウト確認
- タッチ操作の動作確認
