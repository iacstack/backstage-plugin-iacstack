# ADR 0012 · Native public outputs in Golden Paths

Proposed · Development scope for Controller 0.8.5. Qualification and promotion remain separate.

[ADR 0007](0007-dynamic-output-bindings.md) and [ADR 0011](0011-native-offerings-and-runtime-matrix.md) deferred composition pending a controller contract. This proposal replaces that deferral only for explicitly enabled native destinations using [Controller ADR 0029](https://github.com/iacstack/iac-stack-controller/blob/3234ab12ce710f58af09a306e59cb2697152bfac/docs/adr/0029-native-public-output-composition.md).

Extend v1alpha3 with typed public output declarations and one binding per input. Require an earlier, direct, continuous dependency in the same Golden Path, identical types and no context, secret reference, runtime override or unverified value constraint. The offering digest binds the reviewed schema and the workflow. Validate the graph before simulation, preview and trusted submission. Authorize the destination, controller version, claim protocol, source release and every offering again on submission. Preserve earlier manifest bytes when the extension is absent.

The portal never retrieves a runtime value to render Git, interpolates an expression or schedules a run. The controller resolves and freezes references. The runner owns the actual JSON types, readiness checks and public data classification. Operations may show authorized, declared public values with publication identity. Missing, stale or unverifiable evidence cannot establish a current value. Execution metadata stays separate from outputs and decisions.

Verify typed handoff, rejected graphs, renamed nodes, pinned sources, preview equality, publication integrity and older runtimes using local fixtures. Verify actual plans, approvals, failure, recovery and reverse teardown separately in an authorized environment. See the [walkthrough](../golden-path-085.md).
