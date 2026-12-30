import { Schema } from "effect";

export const remoteProjectSchema = Schema.Struct({
  id: Schema.NonEmptyString,
  name: Schema.String,
  createdAt: Schema.Finite,
  updatedAt: Schema.Finite,
  presentation: Schema.optional(Schema.Boolean),
  nodeCount: Schema.Finite,
  compression: Schema.Struct({ codec: Schema.Literal("deflate"), data: Schema.String, originalSize: Schema.Finite }),
  workspaceId: Schema.optional(Schema.NullOr(Schema.String)),
  sharedRole: Schema.optional(Schema.Literals(["owner", "viewer", "editor"])),
  aclVersion: Schema.optional(Schema.Finite),
  ownerEmail: Schema.optional(Schema.NullOr(Schema.String)),
});
export type RemoteProject = typeof remoteProjectSchema.Type;
