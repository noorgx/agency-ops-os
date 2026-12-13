import { Client } from '@notionhq/client';
import type { WorkspacePort } from '../../app/ports.js';

export const ONBOARDING_CHECKLIST = [
  'Kickoff call booked',
  'Access to tools granted',
  'Brand assets received',
  'Billing contact confirmed',
  'First weekly report date set',
];

/** Client pages live in one Notion database (data source) with Name, Email and Status properties. */
export class NotionWorkspace implements WorkspacePort {
  private readonly notion: Client;

  constructor(private readonly opts: { token: string; dataSourceId: string; baseUrl?: string; timeoutMs?: number }) {
    this.notion = new Client({
      auth: opts.token,
      timeoutMs: opts.timeoutMs ?? 10_000,
      ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}),
    });
  }

  async ensureClientPage(input: { name: string; email: string; projects: string[] }): Promise<{ url: string }> {
    const found = await this.notion.dataSources.query({
      data_source_id: this.opts.dataSourceId,
      filter: { property: 'Email', email: { equals: input.email } },
      page_size: 1,
    });
    const hit = found.results[0] as { url?: string } | undefined;
    if (hit?.url) return { url: hit.url };

    const page = (await this.notion.pages.create({
      parent: { type: 'data_source_id', data_source_id: this.opts.dataSourceId },
      properties: {
        Name: { title: [{ text: { content: input.name } }] },
        Email: { email: input.email },
        Status: { select: { name: 'Onboarding' } },
      },
      children: [
        {
          object: 'block',
          type: 'heading_2',
          heading_2: { rich_text: [{ type: 'text', text: { content: 'Onboarding checklist' } }] },
        },
        ...ONBOARDING_CHECKLIST.map((item) => ({
          object: 'block' as const,
          type: 'to_do' as const,
          to_do: { rich_text: [{ type: 'text' as const, text: { content: item } }], checked: false },
        })),
        { object: 'block', type: 'heading_2', heading_2: { rich_text: [{ type: 'text', text: { content: 'Projects' } }] } },
        ...input.projects.map((p) => ({
          object: 'block' as const,
          type: 'bulleted_list_item' as const,
          bulleted_list_item: { rich_text: [{ type: 'text' as const, text: { content: p } }] },
        })),
      ],
    })) as { url: string };
    return { url: page.url };
  }
}
