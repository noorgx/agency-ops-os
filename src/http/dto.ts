/** Request DTOs. Mirrors openapi/openapi.yaml; the contract test keeps them in step. */
import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');

export const IntakeDto = z.object({
  companyName: z.string().trim().min(1).max(120),
  contactName: z.string().trim().min(1).max(120),
  email: z.string().trim().email().max(254),
  currency: z.string().length(3),
  hourlyRate: z.number().positive().max(10_000),
  projects: z
    .array(z.object({ name: z.string().trim().min(1).max(120), budgetHours: z.number().positive().max(100_000).optional() }))
    .min(1)
    .max(20),
});
export type IntakeDto = z.infer<typeof IntakeDto>;

export const InvoiceRunDto = z
  .object({ periodStart: isoDate, periodEnd: isoDate })
  .refine((v) => v.periodEnd >= v.periodStart, { message: 'periodEnd is before periodStart', path: ['periodEnd'] });

export const WeeklyReportQuery = z.object({ clientId: z.string().regex(/^rec[A-Za-z0-9]{14}$/), weekStart: isoDate });
export const UtilizationQuery = z.object({ weekStart: isoDate });
export const JobParams = z.object({
  queue: z.enum(['onboarding.run', 'invoice.client', 'stripe.event']),
  id: z.string().uuid(),
});
