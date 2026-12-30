import { Schema } from "effect";

export const aclSyncEventSchema = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("user_role"),
    userId: Schema.NonEmptyString,
    role: Schema.Literals(["viewer", "editor"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("revoke_user"),
    userId: Schema.NonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literal("guest_role"),
    role: Schema.Literals(["viewer", "editor"]),
  }),
  Schema.Struct({
    kind: Schema.Literal("revoke_guests"),
  }),
]);
export type AclSyncEvent = typeof aclSyncEventSchema.Type;
export const decodeAclSyncEvent = Schema.decodeUnknownOption(aclSyncEventSchema);
