terraform {
  backend "s3" {
    bucket       = "terraform-state-180294209846"
    key          = "aws-ec2-pricecompare/terraform.tfstate"
    region       = "us-west-2"
    use_lockfile = true
    encrypt      = true
  }
}
