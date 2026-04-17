import boto3
from botocore.exceptions import ClientError
from .base import BaseStorage
from typing import BinaryIO, Optional

class S3Storage(BaseStorage):
    """
    S3 compatible storage (AWS, DigitalOcean Spaces, etc.)
    Handles direct streaming to cloud buckets using credentials.
    """
    def __init__(self, 
                 bucket_name: str, 
                 access_key: str, 
                 secret_key: str, 
                 region: str,
                 endpoint_url: Optional[str] = None):
        self.bucket_name = bucket_name
        self.s3_client = boto3.client(
            's3',
            aws_access_key_id=access_key,
            aws_secret_access_key=secret_key,
            region_name=region,
            endpoint_url=endpoint_url
        )

    async def upload(self, file_data: BinaryIO, filename: str, content_type: str) -> str:
        try:
            file_data.seek(0)
            self.s3_client.put_object(
                Bucket=self.bucket_name,
                Key=filename,
                Body=file_data,
                ContentType=content_type
            )
            return f"s3://{self.bucket_name}/{filename}"
        except ClientError as e:
            # In production, log this error
            raise Exception(f"Failed to upload to S3: {str(e)}")

    async def delete(self, filename: str) -> bool:
        try:
            self.s3_client.delete_object(Bucket=self.bucket_name, Key=filename)
            return True
        except ClientError:
            return False

    def generate_signed_url(self, filename: str, expires_in: int = 3600) -> str:
        """Generates a pre-signed URL for temporary access to forensic images/audit logs."""
        try:
            url = self.s3_client.generate_presigned_url(
                'get_object',
                Params={'Bucket': self.bucket_name, 'Key': filename},
                ExpiresIn=expires_in
            )
            return url
        except ClientError as e:
            raise Exception(f"Failed to generate signed URL: {str(e)}")
