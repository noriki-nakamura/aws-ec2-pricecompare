/**
 * EC2 Price Compare - 型定義（JSDoc）
 *
 * フロントエンドで使用するデータモデルの型注釈を定義します。
 */

/**
 * リージョン情報
 * @typedef {Object} RegionInfo
 * @property {string} code - リージョンコード (e.g., "us-east-1")
 * @property {string} name - リージョン表示名 (e.g., "US East (N. Virginia)")
 */

/**
 * EC2 インスタンスの料金レコード
 * @typedef {Object} InstancePricing
 * @property {string} instanceType - インスタンスタイプ名 (e.g., "t3.micro")
 * @property {number} vcpu - vCPU 数
 * @property {number} memory - メモリサイズ（GiB）
 * @property {number} pricePerHour - 1時間あたりの料金（USD、小数点以下6桁保持）
 * @property {string} region - リージョンコード (e.g., "us-east-1")
 * @property {string} operatingSystem - OS 種別 (e.g., "Linux", "Windows")
 * @property {string} instanceFamily - インスタンスファミリー (e.g., "General purpose")
 */

/**
 * 料金データのメタデータ
 * @typedef {Object} Metadata
 * @property {string} lastUpdated - ISO 8601 形式の最終更新日時
 * @property {RegionInfo[]} regions - 利用可能なリージョン一覧
 * @property {string[]} operatingSystems - 利用可能な OS 一覧
 * @property {string[]} instanceFamilies - 利用可能なインスタンスファミリー一覧
 * @property {number} totalRecords - 総レコード数
 * @property {string} source - データソース名（"AWS Bulk Pricing API"）
 */

/**
 * フィルタ状態
 * @typedef {Object} FilterState
 * @property {string|null} region - 選択中のリージョン
 * @property {string|null} operatingSystem - 選択中の OS
 * @property {string|null} instanceFamily - 選択中のインスタンスファミリー
 * @property {string} searchText - テキスト検索文字列
 */

/**
 * ソート状態
 * @typedef {Object} SortState
 * @property {"instanceType"|"vcpu"|"memory"|"pricePerHour"} column - ソート対象カラム
 * @property {"asc"|"desc"} direction - ソート方向
 */
