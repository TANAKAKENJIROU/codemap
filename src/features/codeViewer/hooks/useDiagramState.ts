import { useCallback, useMemo } from 'react';
import { useLocalStorage } from '../../../shared/hooks/useLocalStorage';

/** Expand/collapse state ? persisted as string[] (Set is not JSON-safe). */
export function useDiagramState(storageKey = 'codemap-expanded-nodes') {
  const [expandedList, setExpandedList] = useLocalStorage<string[]>(storageKey, []);

  const expandedNodes = useMemo(() => new Set(expandedList), [expandedList]);

  const isExpanded = useCallback(
    (nodeId: string) => expandedNodes.has(nodeId),
    [expandedNodes],
  );

  const toggleNode = useCallback(
    (nodeId: string) => {
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return list.includes(nodeId) ? list.filter((id) => id !== nodeId) : [...list, nodeId];
      });
    },
    [setExpandedList],
  );

  const expandNode = useCallback(
    (nodeId: string) => {
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return list.includes(nodeId) ? list : [...list, nodeId];
      });
    },
    [setExpandedList],
  );

  const expandAll = useCallback(
    (nodeIds: string[]) => {
      setExpandedList(Array.from(new Set(nodeIds)));
    },
    [setExpandedList],
  );

  const collapseAll = useCallback(() => {
    setExpandedList([]);
  }, [setExpandedList]);

  const expandAllRecursive = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        const related = allNodeIds.filter(
          (id) => id === nodeId || id.startsWith(nodeId + '.') || id.startsWith(nodeId + '[') || id.startsWith(nodeId + '-'),
        );
        // Also include direct path prefixes for code ids
        const more = allNodeIds.filter((id) => id.includes(nodeId) || nodeId.includes(id));
        return Array.from(new Set([...list, nodeId, ...related, ...more]));
      });
    },
    [setExpandedList],
  );

  const collapseAllRecursive = useCallback(
    (nodeId: string, allNodeIds: string[]) => {
      const related = new Set(
        allNodeIds.filter(
          (id) =>
            id === nodeId ||
            id.startsWith(nodeId + '.') ||
            id.startsWith(nodeId + '[') ||
            id.startsWith(nodeId + '-') ||
            id.includes(nodeId),
        ),
      );
      setExpandedList((prev) => {
        const list = Array.isArray(prev) ? prev : [];
        return list.filter((id) => !related.has(id));
      });
    },
    [setExpandedList],
  );

  return {
    expandedNodes,
    expandedList,
    isExpanded,
    toggleNode,
    expandNode,
    expandAll,
    collapseAll,
    expandAllRecursive,
    collapseAllRecursive,
  };
}
