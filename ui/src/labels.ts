export function modelLabel(id: string) {
  switch (id) {
    case 'corax/fast':
      return 'Fast · лёгкое';
    case 'corax/chat':
      return 'DeepSeek Flash · обычное';
    case 'corax/code':
      return 'DeepSeek Code · быстрое';
    case 'corax/code-deep':
      return 'DeepSeek Pro · высокое';
    case 'corax/raw':
      return 'Local 8B · без фильтров';
    default:
      return id.replace('corax/', '');
  }
}
