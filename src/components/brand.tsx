import Link from "next/link";

export function Brand() {
  return (
    <Link className="brand" href="/" aria-label="Meshmind home">
      <span className="brand-symbol" aria-hidden="true"><i /><i /><i /></span>
      meshmind<span className="brand-dot">.</span>
    </Link>
  );
}
