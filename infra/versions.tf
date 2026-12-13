terraform {
  required_version = ">= 1.7.0, < 2.0.0"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "5.29.0"
    }
  }
}

# Authentication comes from CLOUDFLARE_API_TOKEN, never from committed variables.
provider "cloudflare" {}
