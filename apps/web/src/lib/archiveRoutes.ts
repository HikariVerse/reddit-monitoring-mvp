export const explorePath = (project: string, reference?: string) => '/explore?' + new URLSearchParams({
  projectId: project, ...(reference ? { archiveRefId: reference } : {}),
}).toString();

export const archiveSearchPath = (project: string, reference?: string) => explorePath(project, reference) + '&view=archive';
