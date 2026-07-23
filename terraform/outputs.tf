# -----------------------------------------------------------------------------
# Root Module Outputs
# -----------------------------------------------------------------------------

output "cloudfront_domain_name" {
  description = "Domain name of the CloudFront distribution for accessing the static site"
  value       = module.cloudfront.distribution_domain_name
}

output "cloudfront_distribution_id" {
  description = "ID of the CloudFront distribution"
  value       = module.cloudfront.distribution_id
}

output "s3_bucket_name" {
  description = "Name of the S3 bucket for static site and pricing data"
  value       = module.s3.bucket_id
}

output "lambda_function_name" {
  description = "Name of the Lambda function for price data collection"
  value       = module.lambda.function_name
}
