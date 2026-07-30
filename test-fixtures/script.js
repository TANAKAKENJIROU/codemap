export function formatUser(data) {
  const name = capitalize(data.name);
  return { ...data, name };
}

function capitalize(str) {
  return str.charAt(0).toUpperCase() + str.slice(1);
}

export class UserService {
  getUser(id) {
    return formatUser({ id, name: 'guest' });
  }
}
