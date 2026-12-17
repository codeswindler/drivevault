terraform {
  required_version = ">= 1.9"
  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.75" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
  # Remote state for a real environment (S3 with native locking). Left commented:
  # this configuration is validated and planned only, never applied.
  # backend "s3" {
  #   bucket       = "drivevault-terraform-state"
  #   key          = "aws/terraform.tfstate"
  #   region       = "af-south-1"
  #   use_lockfile = true
  #   encrypt      = true
  # }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = {
      project     = "drivevault"
      environment = var.environment
      managed-by  = "terraform"
    }
  }
}
