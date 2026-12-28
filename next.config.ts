import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The old payroll pages, replaced by /personnel.
  redirects: async () => [
    { source: "/payroll", destination: "/personnel/payroll", permanent: false },
    { source: "/payroll/monthly-close", destination: "/personnel/payroll", permanent: false },
    { source: "/reports/payroll", destination: "/personnel/summary", permanent: false },
  ],
};

export default nextConfig;
