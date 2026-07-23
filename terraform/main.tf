terraform {
  required_version = ">= 1.10"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = ">= 6.0"
    }
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

# -----------------------------------------------------------------------------
# S3 Module - Static site hosting and pricing data storage
# -----------------------------------------------------------------------------
module "s3" {
  source = "./modules/s3"

  bucket_name                = "${var.bucket_name_prefix}-${var.environment}"
  cloudfront_distribution_arn = module.cloudfront.distribution_arn
  project_name               = var.project_name
  environment                = var.environment
}

# -----------------------------------------------------------------------------
# CloudFront Module - CDN distribution for S3 static site
# -----------------------------------------------------------------------------
module "cloudfront" {
  source = "./modules/cloudfront"

  s3_bucket_regional_domain_name = module.s3.bucket_regional_domain_name
  s3_bucket_id                   = module.s3.bucket_id
  project_name                   = var.project_name
  environment                    = var.environment
}

# -----------------------------------------------------------------------------
# Lambda Module - Price data collection function
# -----------------------------------------------------------------------------
module "lambda" {
  source = "./modules/lambda"

  function_name              = "${var.project_name}-collector"
  lambda_source_dir          = "${path.root}/../lambda"
  memory_size                = var.lambda_memory_size
  timeout                    = var.lambda_timeout
  s3_bucket_name             = module.s3.bucket_id
  s3_bucket_arn              = module.s3.bucket_arn
  cloudfront_distribution_id = module.cloudfront.distribution_id
  cloudfront_distribution_arn = module.cloudfront.distribution_arn
  log_retention_days         = var.cloudwatch_log_retention_days
  project_name               = var.project_name
  environment                = var.environment
}

# -----------------------------------------------------------------------------
# Scheduler Module - EventBridge daily trigger
# -----------------------------------------------------------------------------
module "scheduler" {
  source = "./modules/scheduler"

  schedule_name       = "${var.project_name}-daily"
  schedule_expression = var.schedule_expression
  lambda_function_arn = module.lambda.function_arn
  project_name        = var.project_name
  environment         = var.environment
}
