
import { createContext, useContext } from "react";
import { Button as KitButton } from "../ui";
import KitMoreInfo from "../MoreInfo";

export const FS = { page: 30, card: 17, line: 17, row: 15, body: 14, meta: 12.5, field: 16 };

export const fieldFs = (phone, size = FS.body) => (phone ? FS.field : size);

export const R = { card: 16, box: 12, control: 10, pill: 999 };

export const btnH = (phone) => (phone ? 44 : 36);
export const chipH = (phone) => (phone ? 44 : 32);

export const btn = (phone) => ({ minHeight: btnH(phone), padding: phone ? "10px 16px" : "6px 14px", fontSize: FS.body, borderRadius: R.control });

export const tapLink = (phone) => (phone ? { minHeight: 44, display: "inline-flex", alignItems: "center" } : {});

export const CardPhone = createContext(false);
export function Button({ style, ...rest }) {
  const phone = useContext(CardPhone);
  const off = rest.disabled ? { opacity: 0.45, cursor: "not-allowed" } : null;
  return <KitButton {...rest} style={{ ...btn(phone), ...style, ...off }} />;
}

export function MoreInfo(props) {
  const phone = useContext(CardPhone);
  return <KitMoreInfo {...props} btnStyle={{ fontSize: FS.meta, ...tapLink(phone) }} />;
}
export const usePhone = () => useContext(CardPhone);
