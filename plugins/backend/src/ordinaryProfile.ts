import { z } from 'zod';
import { digest, dns, label } from './contract';

export const labRevision = '81e31b07149e99becf37a5012faa8b7c2860ff6c';
const commit = z.string().regex(/^[0-9a-f]{40}$/);
const positive = z.number().int().positive().safe();

// Protected operator input only. Digests of local builds are not release pins.
// The installer verifies pod ownership, image IDs, RBAC and CRD storage outside
// the user's named GET permissions. A lease may renew for the same inventory.
const i6 = z.strictObject({
  profile: z.literal('kind-i6'),
  tenant: label,
  catalog: label,
  destination: label,
  policyRevision: digest,
  clusterUID: z.uuid(),
  caSHA256: digest,
  issued: z.iso.datetime(),
  expires: z.iso.datetime(),
  hostVerified: z.literal(true),
  revision: z.literal(labRevision),
  tree: z.literal('546cbe4a88e8099bb2b0092a7600da9b7323060c'),
  vectors: z.literal('0b2f1cc2dc20146f25961499741d5a0c07278b7947a6103a4edf2f68d47e6494'),
  crds: z.literal('ac79fbccb6998557f2853d9bc0609ccd72b874d35e629709faae4f673e49bc83'),
  storedVersions: z.tuple([z.literal('v1alpha1')]),
  artifacts: z.strictObject({
    platform: z.literal('linux/amd64'),
    inventory: digest,
    reader: digest,
    chart: digest,
    rendered: digest,
    controllerManifest: digest,
    argoManifest: digest,
    runnerManifest: digest,
    cli: digest,
    module: digest,
    moduleRevision: commit,
  }),
  deploymentUID: z.uuid(),
  deploymentGeneration: positive,
  capabilitiesUID: z.uuid(),
  configRevision: z.string().min(1).max(128),
  integrationHash: digest,
  integration: z.strictObject({
    namespace: label,
    templateRef: dns,
    serviceAccountName: dns,
    intent: label,
    state: label,
    authorization: label,
    result: label,
    resolvedSource: label,
    approvalRequest: label,
    controllerClaim: z.literal(true),
    reviewDigest: z.literal(true),
  }),
});

// Controller source, tree, conformance checksums and sorted chart CRDs.
export const pins091 = {
  revision: 'e3cbceca50215bbf98cae864b545e41b080d6eb9',
  tree: '66b8f2510e8e62f9ef6555369a7307aeaecd42af',
  vectors: 'ad339e942246a543538008e8a4379a82491dabaccd97baae37ac9ffb67e6c471',
  crds: '2f34dcc89d071e41d3d58c645ab34349f66bf1f3d54af0a2059d878eacc21bcd',
} as const;
export const reader091 = {
  revision: z.literal(pins091.revision),
  tree: z.literal(pins091.tree),
  vectors: z.literal(pins091.vectors),
  crds: z.literal(pins091.crds),
};
export const ordinaryProfile = z.discriminatedUnion('profile', [
  i6,
  i6.extend({ ...reader091, profile: z.literal('kind-091') }),
]);

// An independent observer links the actual admitted spec and the first
// Controller attempt to the immutable flow. Never infer a UID by stack name.
export const ordinaryAdmission = z.strictObject({
  installation: digest,
  source: digest,
  path: z.string().min(1).max(1024),
  revision: commit,
  attempt: z
    .strictObject({
      workflowUID: z.uuid(),
      workflow: label,
      sequence: positive,
      intentHash: digest,
      intent: digest,
    })
    .optional(),
  integrated: z
    .strictObject({
      number: positive,
      head: commit,
      base: commit,
      commit,
      target: z.string().min(1).max(512),
      files: digest,
      independentlyVerified: z.literal(true),
    })
    .optional(),
});
