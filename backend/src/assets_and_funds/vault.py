"""Encryption of provider credentials at rest (fase 4, §5.1).

Only the master key lives outside PostgreSQL: in the keychain locally and in the secrets manager
on the server, handed to the process as a Compose secret file or ``AAF_MASTER_KEY``.
"""

import json
from collections.abc import Mapping

from cryptography.fernet import Fernet, InvalidToken
from pydantic import SecretStr

from assets_and_funds.config import Settings
from assets_and_funds.exceptions import SecretsError


def generate_key() -> str:
    """Return a new master key."""
    return Fernet.generate_key().decode()


class SecretBox:
    """Seals and opens credential sets with the master key."""

    def __init__(self, key: SecretStr) -> None:
        """Create the box.

        Args:
            key: Fernet master key.

        Raises:
            SecretsError: If the key is malformed.
        """
        try:
            self._fernet = Fernet(key.get_secret_value())
        except ValueError:
            raise SecretsError("The master key is not a valid Fernet key") from None

    def seal(self, credentials: Mapping[str, SecretStr]) -> bytes:
        """Encrypt named credentials into an opaque token."""
        plain = {name: value.get_secret_value() for name, value in credentials.items()}
        return self._fernet.encrypt(json.dumps(plain).encode())

    def open(self, token: bytes) -> dict[str, SecretStr]:
        """Decrypt a token produced by ``seal``.

        Raises:
            SecretsError: If the key is wrong or the token was altered.
        """
        try:
            plain = json.loads(self._fernet.decrypt(token))
        except InvalidToken:
            raise SecretsError("Cannot decrypt: wrong master key or corrupted data") from None
        return {name: SecretStr(value) for name, value in plain.items()}

    def encrypt(self, data: bytes) -> bytes:
        """Encrypt a whole file, such as a database backup."""
        return self._fernet.encrypt(data)

    def decrypt(self, token: bytes) -> bytes:
        """Decrypt what ``encrypt`` produced.

        Raises:
            SecretsError: If the key is wrong or the file was altered.
        """
        try:
            return self._fernet.decrypt(token)
        except InvalidToken:
            raise SecretsError("Cannot decrypt: wrong master key or corrupted data") from None


def load_box(settings: Settings) -> SecretBox:
    """Build the box from the key file or the environment.

    Raises:
        SecretsError: If no master key is configured.
    """
    if settings.master_key_file:
        return SecretBox(SecretStr(settings.master_key_file.read_text().strip()))
    if settings.master_key:
        return SecretBox(SecretStr(settings.master_key))
    raise SecretsError("No master key: set AAF_MASTER_KEY or AAF_MASTER_KEY_FILE")
