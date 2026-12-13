# One small VM runs the whole stack with docker compose: about 5 EUR a month.
# State: keep it in a remote backend for team use (see docs/runbook.md).
terraform {
  required_version = ">= 1.8"
  required_providers {
    hcloud = {
      source  = "hetznercloud/hcloud"
      version = "~> 1.52"
    }
  }
}

provider "hcloud" {
  token = var.hcloud_token
}

resource "hcloud_ssh_key" "admin" {
  name       = "agency-ops-admin"
  public_key = var.admin_ssh_public_key
}

# Public: HTTPS only (Caddy). SSH only from the admin address.
resource "hcloud_firewall" "ops" {
  name = "agency-ops"
  rule {
    direction  = "in"
    protocol   = "tcp"
    port       = "443"
    source_ips = ["0.0.0.0/0", "::/0"]
  }
  rule {
    direction  = "in"
    protocol   = "tcp"
    port       = "80"
    source_ips = ["0.0.0.0/0", "::/0"]
  }
  rule {
    direction  = "in"
    protocol   = "tcp"
    port       = "22"
    source_ips = [var.admin_cidr]
  }
}

resource "hcloud_server" "ops" {
  name         = "agency-ops"
  server_type  = var.server_type
  image        = "ubuntu-24.04"
  location     = var.location
  ssh_keys     = [hcloud_ssh_key.admin.id]
  firewall_ids = [hcloud_firewall.ops.id]
  backups      = true
  user_data = templatefile("${path.module}/cloud-init.yaml", {
    api_domain = var.api_domain
    n8n_domain = var.n8n_domain
  })
  labels = { app = "agency-ops" }
}

resource "hcloud_volume" "data" {
  name      = "agency-ops-data"
  size      = 20
  server_id = hcloud_server.ops.id
  automount = true
  format    = "ext4"
}
