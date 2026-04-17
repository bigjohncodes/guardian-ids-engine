from abc import ABC, abstractmethod
from typing import BinaryIO

class BaseStorage(ABC):
    """
    Abstract base class for storage backends.
    Ensures that every adapter implements the same 'upload' interface.
    """

    @abstractmethod
    async def upload(self, file_data: BinaryIO, filename: str, content_type: str) -> str:
        """
        Uploads a file to the storage backend.
        Returns the public or private URL/Reference of the uploaded file.
        """
        pass

    @abstractmethod
    async def delete(self, filename: str) -> bool:
        """
        Deletes a file from the storage backend.
        """
        pass
