output "server_ipv4" { value = hcloud_server.ops.ipv4_address }
output "api_url" { value = "https://${var.api_domain}" }
output "n8n_url" { value = "https://${var.n8n_domain}" }
