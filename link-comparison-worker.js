import { compareLinks } from './link-comparison.js';

self.onmessage = ({ data: { request, config, validation } }) => {
  try {
    self.postMessage({ request, result: compareLinks(config, validation) });
  } catch (error) {
    self.postMessage({ request, error: error.message });
  }
};
