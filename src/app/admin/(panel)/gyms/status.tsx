import { GYM_STATUS_LABEL, type GymStatus } from "@/lib/subscription";

export const GymChip = ({ s }: { s: GymStatus }) => <span className={"chip " + s}>{GYM_STATUS_LABEL[s]}</span>;
