#!/usr/bin/env bash
# Copies the verified images of a release into ECR, where the cluster pulls from.
# Nothing is built: each image keeps its digest, so what runs in production is the
# very image that was scanned, signed and tried in staging.
#
# Usage: bash .github/scripts/promote-to-ecr.sh \
#          <directory from verify-release.sh> <version> <registry> <output directory>
#
# The signatures stay in GitHub's registry. They are checked there, and they cover
# the digest, so an image in ECR with the same digest is the signed one.
#
# Needs the AWS CLI with credentials, and Docker logged in to the registry. On
# success the output directory holds values.yaml and images.txt like the input,
# but pointing at ECR. Neither is written unless all three images are there.
set -euo pipefail

verified="$1"
version="$2"
registry="$3"
out="$4"

# Prints the digest stored under the tag, or nothing when there is no such tag.
# Any other answer stops the script: not being able to look is not "free".
stored_digest() {
  local answer
  if answer="$(aws ecr describe-images --repository-name "$1" --image-ids "imageTag=$2" \
    --query 'imageDetails[0].imageDigest' --output text 2>&1)"; then
    if ! [[ "$answer" =~ ^sha256:[0-9a-f]{64}$ ]]; then
      echo "::error::Unexpected answer about $1:$2: $answer" >&2
      return 1
    fi
    echo "$answer"
  elif ! grep -qF ImageNotFoundException <<<"$answer"; then
    echo "::error::Cannot tell whether $1:$2 exists: $answer" >&2
    return 1
  fi
}

images=()
values=''
for name in api migrate web; do
  source_image="$(awk -v name="$name" '$1 == name { print $2 }' "$verified/images.txt")"
  digest="${source_image##*@}"
  if ! [[ "$source_image" == *@* && "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    echo "::error::$verified/images.txt has no digest for $name"
    exit 1
  fi
  # The repository names of infra/terraform/envs/prod/ecr.tf.
  repository="watch-shop/$name"

  present="$(stored_digest "$repository" "$version")"
  if [ -z "$present" ]; then
    # The manifest is copied as it is. Without --prefer-index=false it would be
    # wrapped in an index, which has another digest.
    docker buildx imagetools create --prefer-index=false \
      --tag "$registry/$repository:$version" "$source_image"
    present="$(stored_digest "$repository" "$version")"
  else
    # An earlier run copied it. The tags of these repositories cannot move.
    echo "$repository:$version is already in ECR"
  fi

  if [ "$present" != "$digest" ]; then
    echo "::error::ECR has ${present:-nothing} as $repository:$version, the release is $digest"
    exit 1
  fi
  echo "$repository:$version is $digest"

  images+=("$name $registry/$repository@$digest")
  values+="$name:"$'\n'"  image:"$'\n'"    repository: $registry/$repository"$'\n'"    digest: $digest"$'\n'
done

mkdir -p "$out"
printf '%s' "$values" >"$out/values.yaml"
printf '%s\n' "${images[@]}" >"$out/images.txt"
