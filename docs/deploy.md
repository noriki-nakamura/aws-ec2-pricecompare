# デプロイ手順書

EC2 Price Compare のデプロイ手順を記載します。

## 前提条件

以下がインストール・設定済みであること:

- AWS CLI v2（`aws configure` で認証済み）
- Terraform >= 1.10
- Python 3.12+
- [uv](https://docs.astral.sh/uv/)（Python パッケージマネージャ）
- 適切な AWS IAM 権限（S3, CloudFront, Lambda, EventBridge, IAM, Pricing API）

## 1. Terraform State 用リソースの事前作成

Terraform の State 管理に使用する S3 バケットを手動で作成します。

> **Note:** Terraform 1.10 以降、S3 バックエンドはネイティブのステートロック（`use_lockfile = true`）をサポートしているため、DynamoDB テーブルは不要です。

```bash
# State 用 S3 バケット
aws s3api create-bucket \
  --bucket ec2-price-compare-tfstate \
  --region ap-northeast-1 \
  --create-bucket-configuration LocationConstraint=ap-northeast-1

aws s3api put-bucket-versioning \
  --bucket ec2-price-compare-tfstate \
  --versioning-configuration Status=Enabled
```

## 2. Terraform によるインフラ構築

### 2.1 変数の設定

`terraform/terraform.tfvars` を環境に合わせて編集します:

```hcl
aws_region                    = "ap-northeast-1"
project_name                  = "ec2-price-compare"
environment                   = "prod"
bucket_name_prefix            = "ec2-price-compare"
lambda_memory_size            = 512
lambda_timeout                = 900
schedule_expression           = "cron(0 0 * * ? *)"
cloudwatch_log_retention_days = 14
```

### 2.2 Terraform 初期化

```bash
cd terraform
terraform init
```

### 2.3 変更内容の確認

```bash
terraform plan
```

出力される変更内容を確認し、問題がなければ次のステップに進みます。

### 2.4 インフラの適用

```bash
terraform apply
```

確認プロンプトで `yes` を入力して適用します。

### 2.5 出力値の確認

```bash
terraform output
```

以下の値が出力されます（後のステップで使用）:

| 出力名 | 用途 |
|--------|------|
| `cloudfront_domain_name` | サイトアクセス URL |
| `cloudfront_distribution_id` | キャッシュ無効化用 |
| `s3_bucket_name` | フロントエンドデプロイ先 |
| `lambda_function_name` | Lambda 関数名 |

## 3. フロントエンドのデプロイ

Terraform の出力値を使って静的ファイルを S3 にアップロードします。

```bash
cd ..  # プロジェクトルートに戻る

# デプロイスクリプトの実行
./scripts/deploy-frontend.sh \
  --bucket $(cd terraform && terraform output -raw s3_bucket_name) \
  --distribution-id $(cd terraform && terraform output -raw cloudfront_distribution_id)
```

または環境変数で指定:

```bash
export S3_BUCKET=$(cd terraform && terraform output -raw s3_bucket_name)
export CLOUDFRONT_DIST_ID=$(cd terraform && terraform output -raw cloudfront_distribution_id)
./scripts/deploy-frontend.sh
```

## 4. Lambda 関数の手動テスト実行

初回デプロイ後、料金データを即座に取得するために Lambda を手動実行します。

```bash
aws lambda invoke \
  --function-name $(cd terraform && terraform output -raw lambda_function_name) \
  --payload '{}' \
  --region ap-northeast-1 \
  response.json

# 結果確認
cat response.json
```

正常に完了すると、以下のような JSON が返されます:

```json
{
  "successful_regions": 28,
  "failed_regions": 0,
  "skipped_records": 0,
  "total_records": 12345
}
```

## 5. 動作確認

CloudFront のドメイン名にブラウザでアクセスして確認します:

```bash
echo "https://$(cd terraform && terraform output -raw cloudfront_domain_name)"
```

### 確認項目

- [ ] ページが正常に表示される
- [ ] 料金テーブルにデータが表示される
- [ ] ソート機能が動作する
- [ ] フィルタ機能が動作する
- [ ] フッターにデータソース情報と最終更新日時が表示される
- [ ] モバイル表示でテーブルが横スクロールできる

## 更新手順

### フロントエンドの更新

コード変更後、デプロイスクリプトを再実行するだけで更新できます:

```bash
./scripts/deploy-frontend.sh -b <BUCKET_NAME> -d <DISTRIBUTION_ID>
```

### Lambda 関数の更新

Lambda のコードを変更した場合は Terraform で更新します:

```bash
cd terraform
terraform plan   # source_code_hash の変更を確認
terraform apply
```

### インフラの変更

Terraform の設定ファイルを変更後:

```bash
cd terraform
terraform plan
terraform apply
```

## トラブルシューティング

### Lambda がタイムアウトする

- `lambda_timeout` を確認（デフォルト 900 秒 = 15 分）
- CloudWatch Logs でエラーを確認: `/aws/lambda/ec2-price-compare-collector`

### データが更新されない

- EventBridge Scheduler の状態を確認
- Lambda の実行ログを確認
- CloudFront キャッシュが無効化されているか確認

### S3 にアクセスできない

- S3 バケットポリシーで CloudFront OAC が許可されているか確認
- パブリックアクセスブロックが有効であること（直接アクセスは不可）

## リソースの削除

プロジェクトを完全に削除する場合:

```bash
# 1. S3 バケットの中身を空にする
aws s3 rm s3://<BUCKET_NAME> --recursive

# 2. Terraform でインフラ削除
cd terraform
terraform destroy

# 3. State 用リソースの削除（任意）
aws s3 rb s3://ec2-price-compare-tfstate --force
```
