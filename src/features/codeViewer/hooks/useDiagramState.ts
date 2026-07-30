import { useCallback, useMemo } from 'react';
import { useLocalStorage } from '../../../shared/hooks/useLocalStorage';

export function useDiagramState(storageKey = 'codemap-expanded-nodes') {
  const [expandedList, setExpandedList] = useLocalStorage<string[]>(storageKey, []);

  const expandedNodes = useMemo(() => new Set(expandedList), [expandedList]);

  const isExpanded = useCallback((nodeId: string) => expandedNodes.has(nodeId), [expandedNodes]);

  const toggleNode = useCallback(
    (nodeId: string) => {
      setExpandedList((prev) =>
        prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId],
      );
    },
    [setExpandedList],
  );

  const expandNode = useCallback(
    (nodeId: string) => {
      setExpandedList((prev) => (prev.includes(nodeId) ? prev : [...prev, nodeId]));
    },
    [setExpandedList],
  );

  const expandAll = useCallback(
    (nodeIds: string[]) => {
      setExpandedList((prev) => [...new Set([...prev, ...nodeIds])]);
    },
    [setExpandedList],
  );

  const collapseAll = useCallback(() => {
    setExpandedList([]);
  }, [setExpandedList]);

  const expandSubtree = useCallback(
    (rootId: string, allIds: string[]) => {
      const related = allIds.filter((id) => id === rootId || id.startsWith(rootId + '-') || id.includes(rootId));
      setExpandedList((prev) => [...new Set([...prev, ...related])]);
    },
    [setExpandedList],
  );

  const collapseSubtree = useCallback(
    (rootId: string, allIds: string[]) => {
      const related = new Set(
        allIds.filter((id) => id === rootId || id.startsWith(rootId + '-') || id.includes(rootId)),
      );
      setExpandedList((prev) => prev.filter((id) => !related.has(id)));
    },
    [setExpandedList],
  );

  return {
    expandedNodes,
    isExpanded,
    toggleNode,
    expandNode,
    expandAll,
    collapseAll,
    expandSubtree,
    collapseSubtree,
  };
}
