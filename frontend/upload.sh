#!/bin/bash

# Delete old frontend folder on the server
gcloud compute ssh ascents-dialog --command "rm -rf /home/luigipizzolito/frontend"

# Create tarball excluding node_modules, dist, and .git
tar --exclude='node_modules' \
    --exclude='dist' \
    --exclude='.git' \
    --exclude='*.log' \
    -czf frontend.tar.gz -C .. frontend

# Upload tarball to the server
gcloud compute scp frontend.tar.gz ascents-dialog:/home/luigipizzolito/

# Extract on the server and clean up
gcloud compute ssh ascents-dialog --command "cd /home/luigipizzolito && tar -xzf frontend.tar.gz && rm frontend.tar.gz"

# Clean up local tarball
rm frontend.tar.gz

echo "Frontend uploaded successfully!"