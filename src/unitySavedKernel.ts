import {computeKernelContexts, computeKernels} from './computeKernels';

export function unitySavedKernel(source: string, selected?: string): string | undefined {
    const contexts = computeKernelContexts(source);
    if (selected !== undefined) return contexts.find(kernel => kernel.name === selected)?.name;
    if (contexts.length === 1 && computeKernels(source).length === 1) return contexts[0].name;
}
