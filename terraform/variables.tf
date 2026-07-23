variable "aws_region" {
  description = "AWS region for resource deployment"
  type        = string
  default     = "ap-northeast-1"
}

variable "project_name" {
  description = "Project name used for resource naming and tagging"
  type        = string
  default     = "ec2-price-compare"
}

variable "environment" {
  description = "Deployment environment (e.g., prod, staging, dev)"
  type        = string
  default     = "prod"
}

variable "bucket_name_prefix" {
  description = "Prefix for S3 bucket names"
  type        = string
  default     = "ec2-price-compare"
}

variable "lambda_memory_size" {
  description = "Memory size for the Lambda function in MB"
  type        = number
  default     = 512
}

variable "lambda_timeout" {
  description = "Timeout for the Lambda function in seconds"
  type        = number
  default     = 900
}

variable "schedule_expression" {
  description = "EventBridge schedule expression for the data pipeline"
  type        = string
  default     = "cron(0 0 * * ? *)"
}

variable "cloudwatch_log_retention_days" {
  description = "Number of days to retain CloudWatch Logs"
  type        = number
  default     = 14
}
