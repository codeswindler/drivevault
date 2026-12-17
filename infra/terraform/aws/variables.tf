variable "region" {
  description = "AWS region. af-south-1 (Cape Town) is the closest to Kenya."
  type        = string
  default     = "af-south-1"
}

variable "environment" {
  type    = string
  default = "staging"
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production."
  }
}

variable "availability_zones" {
  description = "Two or three AZs in the region (listed explicitly so planning needs no AWS lookups)."
  type        = list(string)
  default     = ["af-south-1a", "af-south-1b"]
  validation {
    condition     = length(var.availability_zones) >= 2
    error_message = "Use at least two availability zones."
  }
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "cluster_version" {
  type    = string
  default = "1.34"
}

variable "api_allowed_cidrs" {
  description = "CIDRs allowed to reach the EKS public API endpoint (e.g. the office or VPN egress)."
  type        = list(string)
  default     = ["203.0.113.0/24"] # documentation range placeholder
}

variable "node_instance_types" {
  type    = list(string)
  default = ["t3.large"]
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}
