import { Manifest } from "deno-slack-sdk/mod.ts";
import { ChannelConfigDatastore } from "./datastores/channel_config.ts";
import { FinesDatastore } from "./datastores/fines.ts";
import { RepaymentsDatastore } from "./datastores/repayments.ts";
import { SpellsDatastore } from "./datastores/spells.ts";
import { PoliceFunction } from "./functions/police.ts";
import PoliceWorkflow from "./workflows/police.ts";

export default Manifest({
  name: "Push-up Police",
  description: "Track push-up fines, repayments, and spells.",
  icon: "assets/default_new_app_icon.png",
  workflows: [PoliceWorkflow],
  functions: [PoliceFunction],
  datastores: [
    FinesDatastore,
    RepaymentsDatastore,
    SpellsDatastore,
    ChannelConfigDatastore,
  ],
  outgoingDomains: [],
  botScopes: [
    "commands",
    "chat:write",
    "chat:write.public",
    "channels:read",
    "groups:read",
    "datastore:read",
    "datastore:write",
  ],
});
