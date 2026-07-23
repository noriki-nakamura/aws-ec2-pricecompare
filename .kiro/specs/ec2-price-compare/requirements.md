# Requirements Document

## Introduction

Amazon EC2 の各インスタンスタイプにおける1時間あたりのコストを比較できる Web ユーティリティを構築する。AWS 上にサーバーレス構成（EC2 を使用しない低コスト構成）でホスティングし、料金データは AWS が公開する Pricing API から取得する。

## Glossary

- **Price_Comparison_Site**: EC2 インスタンスタイプの料金比較を行う Web サイト全体を指す
- **Pricing_Data_Fetcher**: AWS Bulk Pricing API からインスタンス料金データを取得するコンポーネント
- **Static_Site**: S3 + CloudFront でホスティングされる静的 Web フロントエンド
- **Data_Pipeline**: 料金データを定期的に取得・加工し、静的ファイルとして出力するバックエンドプロセス
- **Instance_Type**: EC2 のインスタンスタイプ（例: t3.micro, m5.large 等）
- **Region**: AWS リージョン（例: us-east-1, ap-northeast-1 等）
- **Operating_System**: EC2 インスタンスの OS 種別（例: Linux, Windows 等）

## Requirements

### Requirement 1: 料金データの取得

**User Story:** 開発者として、EC2 の最新料金データを自動的に取得したい。それによって、ユーザーに常に最新の料金情報を提供できるようにするため。

#### Acceptance Criteria

1. WHEN Data_Pipeline が実行された時、THE Pricing_Data_Fetcher SHALL AWS Bulk Pricing API から EC2 のオンデマンド料金データを取得する。API 呼び出しのタイムアウトは 300 秒とする
2. WHEN 料金データの取得が完了した時、THE Data_Pipeline SHALL インスタンスタイプ名、vCPU 数、メモリサイズ、1時間あたりの料金（小数点以下4桁）、リージョン、OS 種別を含む構造化データを生成する
3. IF AWS Bulk Pricing API からのデータ取得に失敗した場合（HTTP ステータス 4xx/5xx またはタイムアウト）、THEN THE Data_Pipeline SHALL 最大3回までリトライし、すべてのリトライが失敗した場合はエラーをログに記録し前回取得した料金データを保持する
4. WHEN Data_Pipeline が実行された時、THE Data_Pipeline SHALL 取得した料金データを JSON 形式の静的ファイルとして S3 バケットに出力する
5. IF 一部のリージョンまたはインスタンスタイプのデータ取得に成功し一部が失敗した場合、THEN THE Data_Pipeline SHALL 取得に成功したデータのみを含む構造化データを生成し、失敗したリージョンまたはインスタンスタイプをエラーログに記録する

### Requirement 2: 料金データの定期更新

**User Story:** 運用者として、料金データが定期的に更新されるようにしたい。それによって、手動でデータ更新を行う必要がなくなるため。

#### Acceptance Criteria

1. THE Data_Pipeline SHALL 1日1回、UTC 0:00〜6:00 の間にスケジュール実行される
2. WHEN Data_Pipeline がスケジュール実行された時、THE Data_Pipeline SHALL 最新の料金データを取得し静的ファイルを更新する
3. WHEN 静的ファイルの更新が完了した時、THE Data_Pipeline SHALL 料金データ用の静的ファイルパスを対象として CloudFront のキャッシュ無効化を実行する
4. IF スケジュール実行時に料金データの取得または静的ファイルの更新に失敗した場合、THEN THE Data_Pipeline SHALL エラーをログに記録し、前回更新した静的ファイルを保持する
5. IF CloudFront のキャッシュ無効化に失敗した場合、THEN THE Data_Pipeline SHALL エラーをログに記録し、最大2回まで無効化リクエストを再試行する

### Requirement 3: インスタンスタイプ一覧表示

**User Story:** ユーザーとして、EC2 インスタンスタイプの料金を一覧で確認したい。それによって、コスト効率の良いインスタンスタイプを素早く見つけられるようにするため。

#### Acceptance Criteria

1. WHEN ユーザーが Price_Comparison_Site にアクセスした時、THE Static_Site SHALL インスタンスタイプの一覧を料金テーブル形式で表示し、デフォルトで1時間あたりの料金の昇順でソートする
2. THE Static_Site SHALL 各インスタンスタイプについてインスタンスタイプ名、vCPU 数、メモリサイズ（GiB 単位）、1時間あたりの料金（USD、小数点以下4桁）を表示する
3. WHEN ユーザーがテーブルのカラムヘッダーをクリックした時、THE Static_Site SHALL 該当カラムの値でソートし、同じカラムを再度クリックした場合は昇順と降順を切り替える
4. THE Static_Site SHALL データの最終更新日時を画面上に表示する
5. IF 料金データの読み込みに失敗した場合、THEN THE Static_Site SHALL データを取得できない旨のエラーメッセージを表示し、テーブル領域を空の状態で維持する

### Requirement 4: フィルタリング機能

**User Story:** ユーザーとして、表示されるインスタンスタイプを条件で絞り込みたい。それによって、目的に合ったインスタンスタイプを効率的に探せるようにするため。

#### Acceptance Criteria

1. WHEN ユーザーがリージョンを選択した時、THE Static_Site SHALL 選択されたリージョンの料金データのみを表示し、他のリージョンのデータを非表示にする
2. WHEN ユーザーが OS 種別を選択した時、THE Static_Site SHALL 選択された OS 種別の料金データのみを表示する
3. WHEN ユーザーがインスタンスファミリーを選択した時、THE Static_Site SHALL 選択されたファミリーに属するインスタンスタイプのみを表示する
4. WHEN ユーザーがテキスト検索フィールドに1文字以上の文字列を入力した時、THE Static_Site SHALL 大文字小文字を区別せずにインスタンスタイプ名に部分一致するインスタンスタイプのみを表示する
5. WHEN 複数のフィルタ条件が設定された時、THE Static_Site SHALL すべての条件を AND 条件として適用し、すべてに合致するインスタンスタイプのみを表示する
6. IF フィルタ条件に合致するインスタンスタイプが存在しない場合、THEN THE Static_Site SHALL 該当する結果がない旨のメッセージを表示し、テーブルを空の状態で表示する
7. WHEN ユーザーがフィルタのリセット操作を行った時、THE Static_Site SHALL すべてのフィルタ条件を初期状態に戻し、全インスタンスタイプを表示する

### Requirement 5: 低コスト Web ホスティング

**User Story:** 運用者として、Web サイトを最小限のコストで運用したい。それによって、ユーティリティツールとして採算性を維持できるようにするため。

#### Acceptance Criteria

1. THE Static_Site SHALL Amazon S3 の静的 Web サイトホスティング機能を利用して配信される
2. THE Static_Site SHALL Amazon CloudFront を経由して HTTPS でユーザーにコンテンツを配信し、S3 バケットへの直接パブリックアクセスを許可しない構成とする
3. THE Data_Pipeline SHALL AWS Lambda 関数として実装され、1回の実行が15分以内に完了する
4. THE Data_Pipeline SHALL Amazon EventBridge のスケジュールルールによって1日1回定期実行される
5. THE Price_Comparison_Site SHALL EC2 インスタンスを使用しない構成で構築される

### Requirement 6: レスポンシブ対応

**User Story:** ユーザーとして、スマートフォンやタブレットからも料金比較を行いたい。それによって、デバイスを問わず情報にアクセスできるようにするため。

#### Acceptance Criteria

1. THE Static_Site SHALL 画面幅 1024px 以上（デスクトップ）、768px 以上 1024px 未満（タブレット）、768px 未満（スマートフォン）の 3 段階のブレークポイントに対応したレイアウトを提供し、各ブレークポイントにおいてすべてのテーブルデータおよびフィルタ UI 要素がビューポート内で操作可能な状態で表示される
2. WHILE 画面幅が 768px 未満の場合、THE Static_Site SHALL テーブルを横スクロール可能な形式で表示する
3. WHILE 画面幅が 768px 未満の場合、THE Static_Site SHALL フィルタ条件の選択、ソート操作、およびテキスト検索をタッチ操作で実行可能な状態で提供する

### Requirement 7: データの正確性

**User Story:** ユーザーとして、表示される料金データが正確であることを確認したい。それによって、信頼性のある情報に基づいて意思決定を行えるようにするため。

#### Acceptance Criteria

1. THE Pricing_Data_Fetcher SHALL AWS が公開する公式の Bulk Pricing API のみをデータソースとして使用する
2. WHEN 料金データを構造化データに変換する際、THE Data_Pipeline SHALL 通貨単位を USD とし、料金値を小数点以下6桁まで保持して構造化データを生成する
3. WHEN 料金データの変換が完了した時、THE Data_Pipeline SHALL 変換元の取得レコード数と変換後のレコード数を比較し、欠損がないことをログに記録する
4. IF 変換処理中にレコードのパースに失敗した場合、THEN THE Data_Pipeline SHALL 該当レコードをスキップし、スキップしたレコード数と対象インスタンスタイプ名をエラーログに記録する
5. THE Static_Site SHALL データの取得元が AWS 公式 Bulk Pricing API であること、およびデータの最終取得日時をフッターに表示する
