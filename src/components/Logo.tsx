import nuLogo from "../assets/nu-logo.png";

type Props = { size?: "sm" | "lg"; light?: boolean };

/** National University shield logo, shown on a white tile so it works on blue and white backgrounds. */
export default function Logo({ size = "sm", light = false }: Props) {
  return (
    <span className={`logo-mark${size === "lg" ? " lg" : ""}${light ? " light" : ""}`}>
      <img src={nuLogo} alt="National University logo" draggable={false} />
    </span>
  );
}