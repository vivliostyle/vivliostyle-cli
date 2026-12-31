import { getContainerRuntimeClient, ImageName } from 'testcontainers';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    dockerImage: string;
  }
}

const IMAGE_ENV = 'VIVLIOSTYLE_CLI_IMAGE';

export default async function setup(project: TestProject): Promise<void> {
  const image = process.env[IMAGE_ENV];
  if (!image) {
    throw new Error(`${IMAGE_ENV} must name the image under test.`);
  }
  const client = await getContainerRuntimeClient();
  try {
    await client.image.inspect(ImageName.fromString(image));
  } catch (error) {
    throw new Error(`Failed to inspect the Docker image: ${image}`, {
      cause: error,
    });
  }
  project.provide('dockerImage', image);
}
