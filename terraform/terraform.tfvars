aws_region                    = "us-west-2"
project_name                  = "ec2-price-compare"
environment                   = "prod"
bucket_name_prefix            = "ec2-price-compare"
lambda_memory_size            = 512
lambda_timeout                = 900
schedule_expression           = "cron(0 0 * * ? *)"
cloudwatch_log_retention_days = 14
