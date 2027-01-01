import { z } from 'zod';
import { digest, label } from './contract';

// Names select reviewed registrations, never packages or arbitrary action IDs.
export const key = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);
export const publishing = z
  .object({
    contract: z.literal('v1'),
    repositoryKey: key,
    writer: key,
    reader: key,
    bindingRevision: key,
    reviewPath: key.optional(),
    commitPath: key.optional(),
  })
  .strict();
export const sha = z.string().regex(/^[a-f0-9]{40}$/);
export const taskId = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);
export const reviewId = z.number().int().positive().safe();
export const publicationReceipt = z
  .object({
    version: z.literal('v1'),
    binding: digest,
    repository: z.string().max(512).startsWith('https://'),
    target: label,
    base: sha,
    task: taskId,
    request: z.uuid().optional(),
    url: z.string().max(1024).startsWith('https://'),
  })
  .strict();
export type PublicationReceipt = z.infer<typeof publicationReceipt>;
