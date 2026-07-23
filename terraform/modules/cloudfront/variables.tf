variable "s3_bucket_regional_domain_name" {
  description = "Regional domain name of the S3 bucket to use as CloudFront origin"
  type        = string
}

variable "s3_bucket_id" {
  description = "ID (name) of the S3 bucket used as CloudFront origin"
  type        = string
}

variable "project_name" {
  description = "Project name used for resource naming and tagging"
  type        = string
}

variable "environment" {
  description = "Deployment environment (e.g., prod, staging, dev)"
  type        = string
}
