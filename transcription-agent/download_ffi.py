#!/usr/bin/env python3
"""Download LiveKit FFI library if missing"""
import os
import sys
import urllib.request
import platform

resources_dir = '/usr/local/lib/python3.11/site-packages/livekit/rtc/resources'
so_file = os.path.join(resources_dir, 'liblivekit_ffi.so')

if os.path.exists(so_file):
    print(f'FFI library found at: {so_file}')
    sys.exit(0)

print('FFI library missing, attempting download...')
arch = platform.machine()
print(f'Architecture: {arch}')

# Try multiple possible URLs
urls = [
    f'https://github.com/livekit/client-sdk-python/releases/download/v1.0.24/liblivekit_ffi-{arch}.so',
    f'https://github.com/livekit/client-sdk-python/releases/latest/download/liblivekit_ffi-{arch}.so',
    # Try with different arch names
    f'https://github.com/livekit/client-sdk-python/releases/download/v1.0.24/liblivekit_ffi-linux-{arch}.so',
]

for url in urls:
    try:
        print(f'Trying: {url}')
        os.makedirs(resources_dir, exist_ok=True)
        urllib.request.urlretrieve(url, so_file)
        if os.path.exists(so_file):
            print(f'Downloaded to: {so_file}')
            sys.exit(0)
    except Exception as e:
        print(f'Failed: {e}')
        continue

print('WARNING: Could not download FFI library')
print('The library should be included in the livekit wheel package.')
print('This may indicate an issue with the package installation.')
sys.exit(1)
