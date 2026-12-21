import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypeScript from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/**", ".wrangler/**", "out/**", "next-env.d.ts"] },
  ...nextVitals,
  ...nextTypeScript,
];

export default config;
