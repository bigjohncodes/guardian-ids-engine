import os
import aiofiles
from .base import BaseStorage
from typing import BinaryIO

class LocalStorage(BaseStorage):
    """
    Local filesystem storage for development and testing.
    Stores files in a local directory defined by STORAGE_LOCAL_PATH.
    """
    def __init__(self, base_path: str = "/tmp/guardian_storage"):
        self.base_path = base_path
        if not os.path.exists(self.base_path):
            os.makedirs(self.base_path)

    async def upload(self, file_data: BinaryIO, filename: str, content_type: str) -> str:
        file_path = os.path.join(self.base_path, filename)
        
        # Ensure file_data cursor is at start
        file_data.seek(0)
        
        async with aiofiles.open(file_path, mode='wb') as f:
            await f.write(file_data.read())
            
        return f"file://{file_path}"

    async def delete(self, filename: str) -> bool:
        file_path = os.path.join(self.base_path, filename)
        if os.path.exists(file_path):
            os.remove(file_path)
            return True
        return False

    def generate_signed_url(self, filename: str, expires_in: int = 3600) -> str:
        """Mock signed URL for local development."""
        file_path = os.path.join(self.base_path, filename)
        return f"file://{file_path}?expires={expires_in}"
