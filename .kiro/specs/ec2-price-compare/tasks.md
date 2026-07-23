# Implementation Plan: EC2 Price Compare

## Overview

AWS サーバーレス構成で EC2 インスタンスタイプの料金比較 Web サイトを構築します。Terraform によるインフラ構築、Python 3.12 Lambda によるデータパイプライン、Vanilla JavaScript による静的フロントエンドの3層で段階的に実装を進めます。

## Tasks

- [x] 1. プロジェクト構造とコアインターフェースのセットアップ
  - [x] 1.1 プロジェクトディレクトリ構造を作成する
    - `terraform/` 配下にモジュール構成（`modules/s3`, `modules/cloudfront`, `modules/lambda`, `modules/scheduler`）を作成する
    - `lambda/` 配下に Python ソースコード用ディレクトリを作成する
    - `frontend/` 配下に静的サイトファイル用ディレクトリ（`css/`, `js/`）を作成する
    - `tests/` 配下にバックエンド用（`tests/backend/`）とフロントエンド用（`tests/frontend/`）のテストディレクトリを作成する
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

  - [x] 1.2 Python プロジェクトの初期設定を行う
    - `pyproject.toml` を作成し、依存関係（boto3, requests）とテスト依存関係（pytest, hypothesis）を定義する
    - _Requirements: 5.3_

  - [x] 1.3 フロントエンドテスト環境をセットアップする
    - `package.json` を作成し、vitest と fast-check を devDependencies に追加する
    - vitest の設定ファイルを作成する
    - _Requirements: 3.1, 4.1_

  - [x] 1.4 データモデルの型定義を作成する
    - Python 側に `lambda/models.py` を作成し、`InstancePricing`、`Metadata`、`RegionInfo` のデータクラスを定義する
    - フロントエンド側に `frontend/js/types.js` を作成し、JSDoc による型注釈コメントを記述する
    - _Requirements: 1.2, 3.2, 7.2_

- [x] 2. Data Pipeline コア機能の実装
  - [x] 2.1 RetryHandler モジュールを実装する
    - `lambda/retry_handler.py` に指数バックオフ付きリトライ関数 `with_retry` を実装する
    - `max_retries`（デフォルト3）と `base_delay`（デフォルト1.0秒）をパラメータとして受け取る
    - `ClientError`, `Timeout`, `ConnectionError` を捕捉し、リトライ回数超過時にエラーログを記録して例外を再送出する
    - _Requirements: 1.3, 2.5_

  - [ ]* 2.2 RetryHandler のユニットテストを作成する
    - リトライ成功ケース、全リトライ失敗ケース、指数バックオフの遅延検証を行うテストを作成する
    - _Requirements: 1.3_

  - [x] 2.3 PricingFetcher モジュールを実装する
    - `lambda/pricing_fetcher.py` に `PricingFetcher` クラスを実装する
    - `list_price_lists`: Pricing API の `list_price_lists` を呼び出し、AmazonEC2/USD の価格リスト ARN を取得する
    - `get_price_list_url`: `get_price_list_file_url` で JSON ダウンロード URL を取得する
    - `download_price_list`: HTTP GET でダウンロードし JSON パースする（タイムアウト 300 秒）
    - すべての API 呼び出しに `RetryHandler` を適用する
    - _Requirements: 1.1, 1.3, 7.1_

  - [ ]* 2.4 PricingFetcher のユニットテストを作成する
    - API レスポンスのモックを使い、正常系・HTTP エラー時リトライ・タイムアウト時リトライのテストを作成する
    - _Requirements: 1.1, 1.3_

  - [x] 2.5 DataTransformer モジュールを実装する
    - `lambda/data_transformer.py` に `DataTransformer` クラスを実装する
    - `extract_ec2_ondemand`: 価格リスト JSON から EC2 オンデマンド料金レコードを抽出し、`InstancePricing` のリストに変換する
    - 料金値は小数点以下6桁の精度を保持する
    - パース失敗したレコードはスキップし、スキップ数とインスタンスタイプ名をログに記録する
    - `validate_records`: 入力レコード数と出力レコード数 + スキップ数の整合性を検証し、結果をログに記録する
    - _Requirements: 1.2, 1.5, 7.2, 7.3, 7.4_

  - [ ]* 2.6 DataTransformer のプロパティテストを作成する（Property 1）
    - **Property 1: 構造化データの必須フィールド保持**
    - Hypothesis で有効な価格リスト JSON を生成し、変換後の各レコードに必須フィールド（instanceType, vcpu, memory, pricePerHour, region, operatingSystem）が全て含まれることを検証する
    - **Validates: Requirements 1.2**

  - [ ]* 2.7 DataTransformer のプロパティテストを作成する（Property 9）
    - **Property 9: 料金精度の保持**
    - Hypothesis で有効な料金文字列を生成し、数値変換後に小数点以下6桁の精度が保持されることを検証する
    - **Validates: Requirements 7.2**

  - [ ]* 2.8 DataTransformer のプロパティテストを作成する（Property 10）
    - **Property 10: 変換整合性とスキップレコードの正確性**
    - 有効レコードと不正レコードが混在する入力を生成し、出力レコード数 + スキップレコード数 = 入力レコード数であることを検証する
    - **Validates: Requirements 7.3, 7.4**

- [x] 3. Data Pipeline のデータ出力と統合
  - [x] 3.1 S3Publisher モジュールを実装する
    - `lambda/s3_publisher.py` に `S3Publisher` クラスを実装する
    - `upload_region_data`: リージョン別 JSON ファイルを S3 にアップロードする
    - `upload_metadata`: メタデータ JSON（lastUpdated, regions, operatingSystems, instanceFamilies, totalRecords, source）を生成し S3 にアップロードする
    - `RetryHandler` を適用し、アップロード失敗時は最大3回リトライする
    - _Requirements: 1.4, 2.2, 7.3_

  - [ ]* 3.2 S3Publisher のプロパティテストを作成する（Property 2）
    - **Property 2: JSON シリアライゼーションのラウンドトリップ**
    - Hypothesis で有効な InstancePricing リストを生成し、JSON シリアライズ→デシリアライズ後のデータが元と等価であることを検証する
    - **Validates: Requirements 1.4**

  - [ ]* 3.3 S3Publisher のプロパティテストを作成する（Property 3）
    - **Property 3: 部分失敗時の成功データ保持**
    - リージョンの成功/失敗パターンをランダムに生成し、出力に成功リージョンのデータのみが含まれることを検証する
    - **Validates: Requirements 1.5**

  - [x] 3.4 CacheInvalidator モジュールを実装する
    - `lambda/cache_invalidator.py` に `CacheInvalidator` クラスを実装する
    - `invalidate_data_paths`: CloudFront の `/data/*` パスに対してキャッシュ無効化リクエストを送信する
    - `RetryHandler`（最大2回）を適用する
    - _Requirements: 2.3, 2.5_

  - [ ]* 3.5 CacheInvalidator のユニットテストを作成する
    - 正常系、失敗時リトライ、全リトライ失敗時のエラーログ記録を検証するテストを作成する
    - _Requirements: 2.3, 2.5_

  - [x] 3.6 Lambda ハンドラーを実装する
    - `lambda/handler.py` に `lambda_handler(event, context)` を実装する
    - PricingFetcher → DataTransformer → S3Publisher → CacheInvalidator の順でパイプラインを実行する
    - リージョン単位で処理し、個別リージョンの失敗時は該当リージョンをスキップして続行する
    - 全体の処理結果（成功リージョン数、失敗リージョン数、スキップレコード数）をログに出力する
    - _Requirements: 1.1, 1.2, 1.3, 1.4, 1.5, 2.2, 2.3, 2.4, 5.3, 7.3_

  - [ ]* 3.7 Lambda ハンドラーの統合テストを作成する
    - モック S3/CloudFront/Pricing API を使い、正常系パイプライン実行とリージョン部分失敗時の動作を検証する
    - _Requirements: 1.5, 2.2, 2.4_

- [x] 4. チェックポイント - バックエンドのテスト確認
  - Ensure all tests pass, ask the user if questions arise.

- [x] 5. フロントエンド - データ取得とレンダリング
  - [x] 5.1 メタデータとリージョン別データの取得機能を実装する
    - `frontend/js/app.js` に `fetchMetadata()` と `fetchPricingData(region)` を実装する
    - fetch 失敗時にコンソールエラーを出力し、エラーメッセージを表示する関数 `renderError(message)` を実装する
    - _Requirements: 3.4, 3.5, 7.5_

  - [x] 5.2 テーブルレンダリング機能を実装する
    - `renderTable(instances)` を実装し、各行にインスタンスタイプ名、vCPU 数、メモリサイズ（GiB）、料金（USD、小数点以下4桁）を表示する
    - データの最終更新日時を画面上に表示する
    - フッターにデータソース情報（AWS Bulk Pricing API）と最終取得日時を表示する
    - _Requirements: 3.1, 3.2, 3.4, 7.5_

  - [ ]* 5.3 テーブルレンダリングのプロパティテストを作成する（Property 5）
    - **Property 5: テーブルレンダリングの必須情報包含**
    - fast-check で InstancePricing レコードを生成し、レンダリング結果に必須情報が全て含まれることを検証する
    - **Validates: Requirements 3.2**

  - [x] 5.4 ソート機能を実装する
    - `sortInstances(instances, column, direction)` を実装する
    - カラムヘッダークリックで昇順/降順を切り替えるイベントハンドラーを実装する
    - デフォルトで pricePerHour 昇順ソートを適用する
    - _Requirements: 3.1, 3.3_

  - [ ]* 5.5 ソート機能のプロパティテストを作成する（Property 4）
    - **Property 4: ソートの正確性**
    - fast-check で任意のインスタンスリストとソートカラムを生成し、ソート結果が正しい順序であることを検証する
    - **Validates: Requirements 3.3**

- [x] 6. フロントエンド - フィルタリング機能
  - [x] 6.1 フィルタリング機能を実装する
    - `filterInstances(instances, filters)` を実装する
    - リージョン、OS 種別、インスタンスファミリーのドロップダウンフィルタと、テキスト検索フィールドを実装する
    - 複数条件を AND で適用する
    - フィルタ結果が0件の場合「該当する結果がありません」メッセージを表示する
    - _Requirements: 4.1, 4.2, 4.3, 4.4, 4.5, 4.6_

  - [x] 6.2 フィルタリセット機能を実装する
    - リセットボタンですべてのフィルタを初期状態に戻し、全データを再表示する
    - _Requirements: 4.7_

  - [ ]* 6.3 フィルタリングのプロパティテストを作成する（Property 6）
    - **Property 6: 複合フィルタの AND 条件適用**
    - fast-check でインスタンスリストとフィルタ条件を生成し、結果が全条件を満たすレコードのみを含むことを検証する
    - **Validates: Requirements 4.1, 4.2, 4.3, 4.5**

  - [ ]* 6.4 テキスト検索のプロパティテストを作成する（Property 7）
    - **Property 7: テキスト検索の大文字小文字無視部分一致**
    - fast-check で検索文字列を生成し、結果が大文字小文字無視の部分一致条件を満たすことを検証する
    - **Validates: Requirements 4.4**

  - [ ]* 6.5 フィルタリセットのプロパティテストを作成する（Property 8）
    - **Property 8: フィルタリセットの全データ復元**
    - fast-check でフィルタ状態を生成し、リセット後の結果が元の全データと等しいことを検証する
    - **Validates: Requirements 4.7**

- [x] 7. フロントエンド - HTML/CSS とレスポンシブ対応
  - [x] 7.1 HTML ページ構造を作成する
    - `frontend/index.html` にテーブル、フィルタ UI、ヘッダー、フッターを含むページ構造を作成する
    - フッターにデータソース情報と最終取得日時を配置する
    - _Requirements: 3.1, 3.2, 3.4, 7.5_

  - [x] 7.2 レスポンシブ CSS を実装する
    - `frontend/css/style.css` に3段階ブレークポイント（1024px 以上、768px〜1024px、768px 未満）のスタイルを実装する
    - 768px 未満では横スクロール可能なテーブル表示にする
    - タッチ操作に適した UI サイズ（最小タップターゲット 44px）を確保する
    - _Requirements: 6.1, 6.2, 6.3_

- [x] 8. チェックポイント - フロントエンドのテスト確認
  - Ensure all tests pass, ask the user if questions arise.

- [x] 9. Terraform インフラストラクチャの構築
  - [x] 9.1 Terraform のプロバイダーとバックエンド設定を作成する
    - `terraform/main.tf` に AWS プロバイダー設定を記述する
    - `terraform/backend.tf` に S3 + DynamoDB によるリモート State 管理を設定する
    - `terraform/variables.tf` に入力変数（リージョン、プロジェクト名等）を定義する
    - _Requirements: 5.1, 5.5_

  - [x] 9.2 S3 モジュールを作成する
    - `terraform/modules/s3/` にバケット作成、パブリックアクセスブロック、バケットポリシーのリソースを定義する
    - 静的サイトファイルと料金データ JSON を同一バケットで管理する
    - _Requirements: 5.1, 5.2_

  - [x] 9.3 CloudFront モジュールを作成する
    - `terraform/modules/cloudfront/` に CloudFront ディストリビューション、OAC、HTTPS 強制設定を定義する
    - S3 バケットへのアクセスは OAC 経由のみ許可する
    - _Requirements: 5.2_

  - [x] 9.4 Lambda モジュールを作成する
    - `terraform/modules/lambda/` に Lambda 関数（Python 3.12、メモリ 512MB、タイムアウト 900s）、IAM ロール、CloudWatch Logs を定義する
    - IAM ポリシーに S3 PutObject、CloudFront CreateInvalidation、Pricing API の権限を付与する
    - `archive_file` データソースで Lambda コードを ZIP 化する
    - _Requirements: 5.3_

  - [x] 9.5 EventBridge Scheduler モジュールを作成する
    - `terraform/modules/scheduler/` に日次スケジュール（UTC 0:00）と Scheduler 用 IAM ロールを定義する
    - _Requirements: 2.1, 5.4_

  - [x] 9.6 Terraform のルートモジュールでモジュールを統合する
    - `terraform/main.tf` にモジュール呼び出しと依存関係を記述する
    - `terraform/outputs.tf` に CloudFront ドメイン名、S3 バケット名等の出力値を定義する
    - _Requirements: 5.1, 5.2, 5.3, 5.4, 5.5_

- [x] 10. 静的サイトのデプロイ設定と統合
  - [x] 10.1 静的ファイルのデプロイスクリプトを作成する
    - `scripts/deploy-frontend.sh` を作成し、`aws s3 sync` で `frontend/` の内容を S3 にアップロードする処理を記述する
    - Content-Type の自動設定（HTML, CSS, JS, JSON）を含める
    - _Requirements: 5.1_

  - [x] 10.2 フロントエンドとバックエンドを統合する
    - フロントエンドのデータ取得パスを S3 のデータディレクトリ構造（`/data/metadata.json`, `/data/{region}.json`）に合わせる
    - `app.js` の初期化処理を実装し、メタデータ取得 → フィルタ UI レンダリング → デフォルトリージョンのデータ取得 → テーブルレンダリングの流れを構築する
    - _Requirements: 3.1, 3.4, 4.1, 7.5_

- [x] 11. 最終チェックポイント - 全テスト実行確認
  - Ensure all tests pass, ask the user if questions arise.

## Notes

- `*` マークのタスクはオプションであり、MVP の迅速な構築のためにスキップ可能です
- 各タスクは対応する要件番号を参照しており、トレーサビリティを確保しています
- チェックポイントにて段階的な品質確認を行います
- プロパティテストは Correctness Properties に基づき、普遍的な正しさを検証します
- ユニットテストは具体的なシナリオとエッジケースを検証します
- Terraform の `terraform plan` で変更内容を確認してから `terraform apply` を実行してください

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4", "2.1"] },
    { "id": 2, "tasks": ["2.2", "2.3", "2.5"] },
    { "id": 3, "tasks": ["2.4", "2.6", "2.7", "2.8", "3.1", "3.4"] },
    { "id": 4, "tasks": ["3.2", "3.3", "3.5", "3.6"] },
    { "id": 5, "tasks": ["3.7"] },
    { "id": 6, "tasks": ["5.1", "7.1"] },
    { "id": 7, "tasks": ["5.2", "5.4", "7.2"] },
    { "id": 8, "tasks": ["5.3", "5.5", "6.1"] },
    { "id": 9, "tasks": ["6.2", "6.3", "6.4"] },
    { "id": 10, "tasks": ["6.5", "10.2"] },
    { "id": 11, "tasks": ["9.1"] },
    { "id": 12, "tasks": ["9.2", "9.3", "9.4", "9.5"] },
    { "id": 13, "tasks": ["9.6", "10.1"] }
  ]
}
```
