# 5. Notion API 2025-09-03 (data sources)

Date: 2026-12-13. Status: accepted.

## Context
Notion split databases into data sources in API version 2025-09-03. Old `database_id` parents fail once a database has a second source.

## Decision
`@notionhq/client` 5 (default version 2025-09-03). Pages are created with a `data_source_id` parent; lookup by email uses `dataSources.query`. Config holds the data source id, not the database id.

## Consequences
- Works with multi-source databases.
- Source: [Notion upgrade guide 2025-09-03](https://developers.notion.com/docs/upgrade-guide-2025-09-03).
