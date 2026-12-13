mock_provider "cloudflare" {}

variables {
  account_id = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}

run "first_deploy" {
  command = plan
  assert {
    condition     = cloudflare_worker.tracker.subdomain.enabled && !cloudflare_worker.tracker.subdomain.previews_enabled
    error_message = "Enable production only."
  }
  assert {
    condition     = one(cloudflare_zero_trust_access_policy.members.include).cloudflare_account_member.account_id == var.account_id
    error_message = "Restrict login to the target account."
  }
}

run "protect_worker" {
  command = apply
  assert {
    condition     = one(cloudflare_zero_trust_access_application.tracker.destinations).worker_id == cloudflare_worker.tracker.id && one(cloudflare_zero_trust_access_application.tracker.destinations).type == "preview_worker"
    error_message = "Access must cover only preview deployments."
  }
}
