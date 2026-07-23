variable "schedule_name" {
  description = "Name of the EventBridge Scheduler schedule"
  type        = string
}

variable "schedule_expression" {
  description = "Schedule expression for the EventBridge Scheduler (cron or rate)"
  type        = string
  default     = "cron(0 0 * * ? *)"
}

variable "lambda_function_arn" {
  description = "ARN of the Lambda function to invoke on schedule"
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
