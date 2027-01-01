// Immutable build inputs. Qualification still requires the installed host and workflows.
const common = {
  status: 'unqualified',
  storage: 'v1alpha1',
  write: 'v1alpha1',
  claimProtocol: 'ControllerClaimV1',
  engines: Object.freeze(['argo', 'tekton'] as const),
  // Reference workflows from the same source revision. Production integrations
  // still require their own host attestations and per-target integration hashes.
  examples: Object.freeze({
    'examples/typed-inputs/argo.yaml':
      'bfb9d6d7460de146a5f64f8acec19d67572d4caf139675d24c0170e9e88f291d',
    'examples/typed-inputs/tekton.yaml':
      '57e067fc22ee1291f74bfd03221dd0c2bcafbf2fd72789a2eaee1c92a582f970',
    'examples/typed-inputs/values.yaml':
      'c6439614ade24d1f845809bc80ab46eddd4293beb925fb0d077c976aa8738b39',
  }),
  // Reader bundle, not the Controller release source. See conformance/lock.json.
  readers: Object.freeze({
    controller: '998e81bf152a6547951e86f1a42435c0e1dc8f71',
    manifest: '4c62eccfcdbca44203a382d88a0aa4dbacabc3c3e5b5434443d802139d753c8c',
    schema: '6df49588bd9ae062efb19240824623724956a86cbe63fd3b84d81100f73a0087',
  }),
} as const;
export const releaseProfiles = Object.freeze({
  'v0.8.5': Object.freeze({
    ...common,
    version: 'v0.8.5',
    revision: '3234ab12ce710f58af09a306e59cb2697152bfac',
    served: Object.freeze(['v1alpha1'] as const),
    crdsSHA256: '4e3662d9d5b7949869375ac4f1a28b97d31cdca8288e83b5346d3de891e8c2cf',
    chartSHA256: '947da99b840222c59f6d3004ccea155224d11525458e046eee670fa6af04de23',
    controllerSHA256: '727441c925c7c8a6c0b2adb2643c34f81769977e02cadc29d316f88b561f92e5',
    runners: Object.freeze({
      opentofu: 'f4659b9658e9df58b333130a25ef4a8676ebf6aa68c7784d295dec7c3d95c031',
      terraform: '75dba0271cdd6c5213f84b4d6101a4c389adda82be7e1c24948ea5881042decf',
    }),
    cliLinuxAmd64SHA256: '051f19b179a7aa38467c337acd3d82ee854a87522137b72d95b588b3985e334f',
  } as const),
  'v0.8.7': Object.freeze({
    ...common,
    version: 'v0.8.7',
    revision: '2fea7118718dfc63e09d5a1c9036b98c8c3d29af',
    served: Object.freeze(['v1alpha1', 'v1beta1'] as const),
    crdsSHA256: '92e8099c3cc9cab5b2df7f07be4b7744b20310281034211b3eac763f0ef47718',
    chartSHA256: 'd7cd7d41fb4b08297345ec0c878f713da8eae00e52469ad5f0e2adf450918ff6',
    controllerSHA256: '70ed7475aee53f7b0d70ff8aba2b39f4e6ad00d1ea6d033eb2a9644de1ec9d86',
    runners: Object.freeze({
      opentofu: 'ed862cdbc0bca0bc01cc28ae2b8f326eeb37dc1a8b79bc5fb95c4a9f40cdc552',
      terraform: '50231d9a2539e25405761c7ff4c3c72b641c4cf5cc10d42ddf7a2c6a755ca9c2',
      ansible: '1dc86ea7b87042156c266c6f37c66c3ad78a9f5b053c222e538efb974daede64',
    }),
    cliLinuxAmd64SHA256: 'a9fbdc5ee6b344a733938b9fd062ac00128bf8efff920c8ac385821cebf31dbc',
  } as const),
});

// The r3 snapshot has identical CRD bytes and a different source revision.
export const experimental = Object.freeze({
  version: 'v0.8.7',
  status: 'experimental',
  revision: 'aac4e1b71f78c5601454a47aef9ca7c3e94f9f3f',
  crdsSHA256: '92e8099c3cc9cab5b2df7f07be4b7744b20310281034211b3eac763f0ef47718',
} as const);
export function supportsNativeBindings(version?: string): version is keyof typeof releaseProfiles {
  return !!version && Object.hasOwn(releaseProfiles, version);
}
type Pins = {
  version?: string;
  sourceRevision?: string;
  controller: string;
  runner: string;
  crds: string;
};
export function matchesRuntimePins(pins: Pins, kind: 'deployment' | 'destination') {
  const { version, sourceRevision, controller, crds, runner } = pins;
  const profile = Object.values(releaseProfiles).find(
    (p) => p.controllerSHA256 === controller || p.revision === sourceRevision,
  );
  if (profile)
    return (
      profile.version === version &&
      profile.revision === sourceRevision &&
      profile.controllerSHA256 === controller &&
      profile.crdsSHA256 === crds &&
      Object.values(profile.runners).some((digest) => digest === runner)
    );
  // Older detached destinations have only the 64-character attestation. They
  // cannot opt in to either published image by omitting its source revision.
  if (kind === 'destination' && sourceRevision !== undefined) return false;
  if (version === experimental.version)
    return (
      (kind === 'destination' || sourceRevision === experimental.revision) &&
      crds === experimental.crdsSHA256
    );
  return (
    sourceRevision !== experimental.revision &&
    (version === undefined || version === 'v0.8.0' || version === 'v0.8.5')
  );
}

type Capability =
  | 'ordinaryStacks'
  | 'nativeBindings'
  | 'catalog'
  | 'composition'
  | 'impact'
  | 'attempts'
  | 'delegatedCommands';

// Pass the result of runtime(c). Adapter availability grants no access. Each
// command still checks the scoped grant, current target, engine and operation.
export function controllerCapability(version: string | undefined, capability: Capability) {
  if (version !== 'v0.6.0' && version !== 'v0.8.0' && !supportsNativeBindings(version))
    return { status: 'incompatible', reason: 'unknown-version' } as const;
  if (
    capability === 'ordinaryStacks' ||
    capability === 'delegatedCommands' ||
    (capability === 'nativeBindings' && supportsNativeBindings(version))
  )
    return { status: 'supported', reason: 'adapter-available' } as const;
  // A declared dependency, publication or current attempt proves none of these.
  return { status: 'unavailable', reason: 'adapter-unavailable' } as const;
}
