import Link from "next/link";
import styles from "./Navigation.module.css";

export function Navigation() {
  const links = [
    { href: "/dashboard", label: "Dashboard" },
    { href: "/portfolio/exposure", label: "Exposure" },
    { href: "/market", label: "Market" },
    { href: "/grading", label: "Grading" },
    { href: "/tax", label: "Tax" },
    { href: "/import", label: "Import" },
  ];

  return (
    <nav className={styles.nav}>
      <div className={styles.container}>
        <div className={styles.wrapper}>
          <h1>Portfolio</h1>
          <div className={styles.navLinks}>
            {links.map((link) => (
              <Link key={link.href} href={link.href} className={styles.link}>
                {link.label}
              </Link>
            ))}
          </div>
        </div>
      </div>
    </nav>
  );
}
