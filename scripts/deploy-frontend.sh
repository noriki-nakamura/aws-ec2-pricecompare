#!/usr/bin/env bash
set -euo pipefail

##############################################################################
# deploy-frontend.sh
#
# frontend/ ディレクトリの内容を S3 バケットにデプロイするスクリプト。
# Content-Type を拡張子に応じて適切に設定し、CloudFront キャッシュ無効化も
# オプションで実行します。
##############################################################################

# --------------------------------------------------------------------------
# 定数
# --------------------------------------------------------------------------
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
FRONTEND_DIR="${PROJECT_ROOT}/frontend"

# --------------------------------------------------------------------------
# 使用方法
# --------------------------------------------------------------------------
usage() {
  cat <<EOF
Usage: $(basename "$0") [OPTIONS]

frontend/ の内容を S3 バケットにデプロイします。

Options:
  -b, --bucket BUCKET_NAME       S3 バケット名（必須、または S3_BUCKET 環境変数で指定）
  -d, --distribution-id DIST_ID  CloudFront ディストリビューション ID（任意）
  -h, --help                     このヘルプを表示する

Environment Variables:
  S3_BUCKET              S3 バケット名（--bucket の代替）
  CLOUDFRONT_DIST_ID     CloudFront ディストリビューション ID（--distribution-id の代替）

Examples:
  $(basename "$0") --bucket my-site-bucket
  $(basename "$0") -b my-site-bucket -d E1234567890ABC
  S3_BUCKET=my-site-bucket $(basename "$0")
EOF
  exit 0
}

# --------------------------------------------------------------------------
# 引数パース
# --------------------------------------------------------------------------
BUCKET="${S3_BUCKET:-}"
DIST_ID="${CLOUDFRONT_DIST_ID:-}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    -b|--bucket)
      BUCKET="$2"
      shift 2
      ;;
    -d|--distribution-id)
      DIST_ID="$2"
      shift 2
      ;;
    -h|--help)
      usage
      ;;
    *)
      echo "Error: 不明なオプション: $1" >&2
      echo "ヘルプを表示するには --help を使用してください。" >&2
      exit 1
      ;;
  esac
done

# バケット名の必須チェック
if [[ -z "${BUCKET}" ]]; then
  echo "Error: S3 バケット名が指定されていません。" >&2
  echo "--bucket オプションまたは S3_BUCKET 環境変数で指定してください。" >&2
  echo "ヘルプを表示するには --help を使用してください。" >&2
  exit 1
fi

# frontend ディレクトリの存在チェック
if [[ ! -d "${FRONTEND_DIR}" ]]; then
  echo "Error: frontend ディレクトリが見つかりません: ${FRONTEND_DIR}" >&2
  exit 1
fi

S3_URI="s3://${BUCKET}"

echo "===== フロントエンドデプロイ開始 ====="
echo "  バケット: ${BUCKET}"
echo "  ソース:   ${FRONTEND_DIR}"
echo "  宛先:     ${S3_URI}"
[[ -n "${DIST_ID}" ]] && echo "  CloudFront: ${DIST_ID}"
echo ""

# --------------------------------------------------------------------------
# S3 同期 - Content-Type 別にアップロード
#
# aws s3 sync は --exclude/--include パターンで対象を絞り込み、
# --content-type で明示的に MIME タイプを指定します。
# --------------------------------------------------------------------------

# HTML ファイル
echo "[1/4] HTML ファイルをアップロード中..."
aws s3 sync "${FRONTEND_DIR}" "${S3_URI}" \
  --delete \
  --exclude "*" \
  --include "*.html" \
  --content-type "text/html; charset=utf-8" \
  --exclude ".*" \
  --exclude "*/.*"

# CSS ファイル
echo "[2/4] CSS ファイルをアップロード中..."
aws s3 sync "${FRONTEND_DIR}" "${S3_URI}" \
  --delete \
  --exclude "*" \
  --include "*.css" \
  --content-type "text/css; charset=utf-8" \
  --exclude ".*" \
  --exclude "*/.*"

# JavaScript ファイル
echo "[3/4] JavaScript ファイルをアップロード中..."
aws s3 sync "${FRONTEND_DIR}" "${S3_URI}" \
  --delete \
  --exclude "*" \
  --include "*.js" \
  --content-type "application/javascript; charset=utf-8" \
  --exclude ".*" \
  --exclude "*/.*"

# JSON ファイル
echo "[4/4] JSON ファイルをアップロード中..."
aws s3 sync "${FRONTEND_DIR}" "${S3_URI}" \
  --delete \
  --exclude "*" \
  --include "*.json" \
  --content-type "application/json; charset=utf-8" \
  --exclude ".*" \
  --exclude "*/.*"

echo ""
echo "S3 同期が完了しました。"

# --------------------------------------------------------------------------
# CloudFront キャッシュ無効化（オプション）
# --------------------------------------------------------------------------
if [[ -n "${DIST_ID}" ]]; then
  echo ""
  echo "CloudFront キャッシュ無効化を実行中..."
  INVALIDATION_ID=$(aws cloudfront create-invalidation \
    --distribution-id "${DIST_ID}" \
    --paths "/*" \
    --query 'Invalidation.Id' \
    --output text)
  echo "  無効化リクエスト ID: ${INVALIDATION_ID}"
  echo "  キャッシュ無効化が開始されました。反映まで数分かかる場合があります。"
fi

echo ""
echo "===== デプロイ完了 ====="
