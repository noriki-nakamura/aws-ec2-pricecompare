# EC2 Price Compare

Amazon EC2 インスタンスタイプの料金比較 Web サイトです。AWS サーバーレス構成で低コスト運用を実現しています。

## 概要

AWS Bulk Pricing API から EC2 オンデマンド料金を日次で自動取得し、リージョン別・OS 別・インスタンスファミリー別に比較できる静的 Web サイトを提供します。

### 主な機能

- インスタンスタイプ別の料金一覧表示（vCPU、メモリ、時間単価）
- カラムヘッダークリックによるソート（昇順/降順）
- リージョン・OS・インスタンスファミリーによるフィルタリング
- インスタンスタイプ名のテキスト検索
- レスポンシブ対応（デスクトップ / タブレット / モバイル）

## アーキテクチャ

```
ユーザー → CloudFront (HTTPS) → S3 (静的サイト + JSON データ)
                                       ↑
EventBridge Scheduler → Lambda → AWS Bulk Pricing API
(日次 UTC 0:00)          ↓
                        S3 (リージョン別 JSON)
                          ↓
                        CloudFront キャッシュ無効化
```

| コンポーネント | AWS サービス | 用途 |
|--------------|-------------|------|
| コンテンツ配信 | CloudFront | HTTPS 配信、OAC による S3 アクセス制御 |
| 静的ホスティング | S3 | HTML/CSS/JS + 料金データ JSON |
| データ収集 | Lambda (Python 3.12) | Pricing API からデータ取得・変換 |
| スケジューリング | EventBridge Scheduler | 日次バッチ実行 |
| IaC | Terraform | インフラ管理 |

## プロジェクト構成

```
├── frontend/           # 静的サイト（Vanilla JS, バンドラ不要）
│   ├── index.html
│   ├── css/style.css
│   └── js/app.js
├── lambda/             # Data Pipeline（Python 3.12）
│   ├── handler.py
│   ├── pricing_fetcher.py
│   ├── data_transformer.py
│   ├── s3_publisher.py
│   ├── cache_invalidator.py
│   ├── retry_handler.py
│   └── models.py
├── terraform/          # インフラ定義
│   ├── main.tf
│   ├── variables.tf
│   ├── outputs.tf
│   ├── backend.tf
│   └── modules/
│       ├── s3/
│       ├── cloudfront/
│       ├── lambda/
│       └── scheduler/
├── tests/
│   ├── backend/        # Python テスト（pytest）
│   └── frontend/       # JavaScript テスト（vitest + fast-check）
├── scripts/
│   └── deploy-frontend.sh
├── pyproject.toml      # Python 依存関係
└── package.json        # JS テスト依存関係
```

## セットアップ

### 前提条件

- Python 3.12+
- Node.js 20+
- [uv](https://docs.astral.sh/uv/) (Python パッケージマネージャ)
- Terraform 1.5+
- AWS CLI（認証設定済み）

### ローカル開発環境

```bash
# Python 依存関係のインストール
uv sync --all-extras

# Node.js 依存関係のインストール
npm install
```

### テスト実行

```bash
# バックエンドテスト
uv run pytest tests/backend/ -v

# フロントエンドテスト
npx vitest run
```

## デプロイ

デプロイの詳細は [docs/deploy.md](docs/deploy.md) を参照してください。

簡易手順:

```bash
# 1. Terraform でインフラ構築
cd terraform
terraform init
terraform plan
terraform apply

# 2. フロントエンドを S3 にデプロイ
cd ..
./scripts/deploy-frontend.sh -b <BUCKET_NAME> -d <DISTRIBUTION_ID>
```

## ライセンス

[MIT License](LICENSE)

## データソース

料金データは [AWS Bulk Pricing API](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/using-pelong.html) から取得しています。
