// Only the static Pages build opts in. Local and self-hosted builds use the API.
export const DEMO_MODE = import.meta.env.VITE_DEMO_MODE === '1';
