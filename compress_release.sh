#!/bin/bash

# Script to compress the entire project directory into release.tar.gz
# Run this from the project root directory

echo "Compressing project directory to release.tar.gz..."
tar -czf ../release.tar.gz .

if [ $? -eq 0 ]; then
    echo "Compression successful. Created release.tar.gz"
    mv ../release.tar.gz .
    ls -lh release.tar.gz
else
    echo "Compression failed."
    exit 1
fi