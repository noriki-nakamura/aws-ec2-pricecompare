output "schedule_arn" {
  description = "The ARN of the EventBridge Scheduler schedule"
  value       = aws_scheduler_schedule.daily.arn
}

output "role_arn" {
  description = "The ARN of the IAM role used by the scheduler"
  value       = aws_iam_role.scheduler.arn
}
